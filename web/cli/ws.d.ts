declare module 'ws' {
  import type { EventEmitter } from 'node:events'
  import type { IncomingMessage } from 'node:http'
  import type { AddressInfo } from 'node:net'
  import type { Duplex } from 'node:stream'

  export class WebSocket extends EventEmitter {
    constructor(address: string, options?: { origin?: string; headers?: Record<string, string> })
    readonly readyState: number
    readonly OPEN: number
    readonly CLOSED: number
    send(text: string): void
    ping(): void
    close(code?: number): void
    terminate(): void
    on(event: 'message', listener: (data: Buffer, isBinary: boolean) => void): this
    on(event: 'open' | 'close' | 'pong', listener: () => void): this
    on(event: 'error', listener: (error: Error) => void): this
    on(
      event: 'unexpected-response',
      listener: (request: unknown, response: IncomingMessage) => void,
    ): this
  }
  export class WebSocketServer extends EventEmitter {
    constructor(options: { noServer: true } | { port: number; host: string })
    readonly clients: Set<WebSocket>
    address(): AddressInfo
    close(): void
    handleUpgrade(
      request: IncomingMessage,
      socket: Duplex,
      head: Buffer,
      take: (socket: WebSocket) => void,
    ): void
  }
}
