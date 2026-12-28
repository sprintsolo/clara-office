import {
  isProof,
  newNonce,
  parseChallenge,
  parseRequest,
  parseWelcome,
  prove,
  PROTOCOL_VERSION,
  type Answer,
  type ConnectionCode,
  type Description,
  type Handshake,
  type Proof,
  type Request,
} from './agent-protocol'

export interface DocumentForAgent {
  allow(allowed: boolean): Promise<unknown>
  run(name: string, input: unknown): Promise<unknown>
  describe(): Promise<Description>
}
export type Failure = 'canceled' | 'no-agent' | 'other-version' | 'document-replaced'
export type Outcome = 'connected' | Failure

type Connection =
  | { is: 'off' }
  | { is: 'connecting'; socket: WebSocket; settle(outcome: Outcome): void }
  | { is: 'on'; socket: WebSocket }

let connection: Connection = { is: 'off' }
let openDocument: DocumentForAgent | null = null
let withdrawn: Promise<unknown> = Promise.resolve()
const listeners = new Set<() => void>()

function change(to: Connection): void {
  connection = to
  for (const listener of listeners) listener()
}
export const connectionState = (): Connection['is'] => connection.is
export function onConnectionChange(listener: () => void): () => void {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}
export const offerDocument = (document: DocumentForAgent): void => void (openDocument = document)

export function endConnection(why: Failure = 'canceled'): void {
  if (connection.is === 'off') return
  const ended = connection
  change({ is: 'off' })
  ended.socket.close()
  withdrawn = openDocument!.allow(false)
  if (ended.is === 'connecting') ended.settle(why)
}

export function connectAgent({ port, secret }: ConnectionCode): Promise<Outcome> {
  const document = openDocument
  if (!document) throw new Error('this page connects no agent')
  endConnection()
  const socket = new WebSocket(`ws://127.0.0.1:${port}`)
  const isCurrent = () => connection.is !== 'off' && connection.socket === socket
  const fail = (why: Failure) => {
    if (isCurrent()) endConnection(why)
  }

  return new Promise((settle) => {
    let take = answerChallenge
    async function answerChallenge(data: unknown): Promise<void> {
      const challenge = parseChallenge(data)
      if (!challenge) return fail('no-agent')
      if (challenge.version !== PROTOCOL_VERSION) return fail('other-version')
      const handshake = { secret, doorNonce: challenge.nonce, pageNonce: newNonce() }
      const proof: Proof = {
        type: 'proof',
        version: PROTOCOL_VERSION,
        nonce: handshake.pageNonce,
        proof: await prove('page', handshake),
      }
      take = (next) => checkWelcome(next, handshake)
      if (isCurrent()) socket.send(JSON.stringify(proof))
    }
    async function checkWelcome(data: unknown, handshake: Handshake): Promise<void> {
      const welcome = parseWelcome(data)
      if (!welcome || !(await isProof(welcome.proof, 'agent', handshake))) return fail('no-agent')
      if (!isCurrent()) return
      take = async (request) => void answer(parseRequest(request))
      await withdrawn
      if (!isCurrent()) return
      await document!.allow(true)
      if (!isCurrent()) return
      change({ is: 'on', socket })
      settle('connected')
    }
    async function answer(request: Request | null): Promise<void> {
      if (!request) return
      const { id } = request
      const answered: Answer = await (
        request.type === 'describe'
          ? document!.describe()
          : document!.run(request.name, request.input)
      ).then(
        (value) => ({ type: 'answer', id, value }),
        (error: unknown) => ({
          type: 'answer',
          id,
          error: error instanceof Error ? error.message : String(error),
        }),
      )
      if (isCurrent() && socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(answered))
    }

    let earlier: Promise<void> = Promise.resolve()
    socket.addEventListener('message', ({ data }) => {
      earlier = earlier
        .then(() => (isCurrent() ? take(data) : undefined))
        .catch((error: unknown) => {
          console.error(error)
          fail('no-agent')
        })
    })
    socket.addEventListener('close', () => fail('no-agent'))
    change({ is: 'connecting', socket, settle })
  })
}
