import { createServer, type IncomingMessage } from 'node:http'
import type { AddressInfo, Socket } from 'node:net'
import { WebSocketServer, type WebSocket } from 'ws'
import {
  formatCode,
  isProof,
  newNonce,
  newSecret,
  parseProof,
  prove,
  PROTOCOL_VERSION,
  type Challenge,
  type Welcome,
} from '../runtime/agent-protocol'

const LOOPBACK = '127.0.0.1'
const LARGEST_HANDSHAKE = 4096
const TEN_MINUTES = 600_000
const TEN_SECONDS = 10_000

export interface DoorOptions {
  site: string
  onDocument(document: WebSocket): void
  opensForMs?: number
  handshakeMs?: number
}
export interface Door {
  code: string
  close(): void
}

export async function openDoor({
  site,
  onDocument,
  opensForMs = TEN_MINUTES,
  handshakeMs = TEN_SECONDS,
}: DoorOptions): Promise<Door> {
  const secret = newSecret()
  const server = createServer((_request, response) => void response.writeHead(403).end())
  const sockets = new WebSocketServer({ noServer: true })
  let isOpen = true

  function close(except?: WebSocket): void {
    isOpen = false
    clearTimeout(expiry)
    server.close()
    server.closeAllConnections()
    for (const each of sockets.clients) if (each !== except) each.terminate()
  }

  function greet(peer: WebSocket, connection: Socket, early: number): void {
    const doorNonce = newNonce()
    const refuse = () => peer.terminate()
    const tooSlow = setTimeout(refuse, handshakeMs)
    let received = early
    const count = (chunk: Buffer) => {
      received += chunk.length
      if (received > LARGEST_HANDSHAKE) refuse()
    }
    connection.on('data', count)
    peer.on('close', () => clearTimeout(tooSlow))
    peer.on('error', refuse)

    async function check(data: Buffer, isBinary: boolean): Promise<void> {
      const message = isBinary ? null : parseProof(data.toString())
      if (message?.version !== PROTOCOL_VERSION) return refuse()
      const handshake = { secret, doorNonce, pageNonce: message.nonce }
      const isRight = await isProof(message.proof, 'page', handshake)
      const proof = await prove('agent', handshake)
      const isStillThere = peer.readyState === peer.OPEN && received <= LARGEST_HANDSHAKE
      if (!isRight || !isOpen || !isStillThere) return refuse()
      close(peer)
      clearTimeout(tooSlow)
      connection.off('data', count)
      onDocument(peer)
      peer.send(JSON.stringify({ type: 'welcome', proof } satisfies Welcome))
    }
    peer.once('message', (data: Buffer, isBinary: boolean) => void check(data, isBinary))
    peer.send(
      JSON.stringify({
        type: 'challenge',
        version: PROTOCOL_VERSION,
        nonce: doorNonce,
      } satisfies Challenge),
    )
  }

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, LOOPBACK, resolve)
  })
  const { port } = server.address() as AddressInfo
  const isFromTheSite = ({ headers, socket }: IncomingMessage) =>
    headers.host === `${LOOPBACK}:${port}` &&
    headers.origin === site &&
    socket.remoteAddress === LOOPBACK
  server.on('upgrade', (request, socket, head) => {
    if (!isOpen || !isFromTheSite(request))
      return socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n', () =>
        socket.destroy(),
      )
    sockets.handleUpgrade(request, socket, head, (peer) => greet(peer, request.socket, head.length))
  })
  const expiry = setTimeout(() => close(), opensForMs)
  return { code: formatCode({ port, secret }), close: () => close() }
}
