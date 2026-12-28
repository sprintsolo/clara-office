import { once } from 'node:events'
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
const CODE_LASTS_MS = 600_000
const LONGEST_HANDSHAKE_MS = 10_000
export const MOST_HANDSHAKES = 32
export const MOST_CONNECTIONS = 128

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
  opensForMs = CODE_LASTS_MS,
  handshakeMs = LONGEST_HANDSHAKE_MS,
}: DoorOptions): Promise<Door> {
  const secret = newSecret()
  const server = createServer((_request, response) => void response.writeHead(403).end())
  server.maxConnections = MOST_CONNECTIONS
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
      const isStillThere = peer.readyState === peer.OPEN && received <= LARGEST_HANDSHAKE
      if (!isRight || !isOpen || !isStillThere) return refuse()
      close(peer)
      clearTimeout(tooSlow)
      connection.off('data', count)
      const proof = await prove('agent', handshake)
      if (peer.readyState !== peer.OPEN) return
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

  await once(server.listen(0, LOOPBACK), 'listening')
  server.on('error', () => close())
  const { port } = server.address() as AddressInfo
  const isFromTheSite = ({ headers, socket }: IncomingMessage) =>
    headers.host === `${LOOPBACK}:${port}` &&
    headers.origin === site &&
    socket.remoteAddress === LOOPBACK
  server.on('upgrade', (request, socket, head) => {
    const turnAway = (status: string) => {
      const drop = () => void socket.destroy()
      socket.on('error', drop)
      socket.end(`HTTP/1.1 ${status}\r\nConnection: close\r\n\r\n`, drop)
    }
    if (!isOpen || !isFromTheSite(request)) return turnAway('403 Forbidden')
    if (sockets.clients.size >= MOST_HANDSHAKES) return turnAway('503 Service Unavailable')
    sockets.handleUpgrade(request, socket, head, (peer) => greet(peer, request.socket, head.length))
  })
  const expiry = setTimeout(() => close(), opensForMs)
  return { code: formatCode({ port, secret }), close: () => close() }
}
