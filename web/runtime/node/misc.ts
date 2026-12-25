/** Node modules the browser has no counterpart for; reached only by features that are off. */
import EventEmitter from 'events'
import { unavailable } from '../unavailable'

export { EventEmitter }
export const lookup = unavailable('dns.lookup')
export const createServer = unavailable('http.createServer')
/** A page opens no sockets, so every program an editor looks for is one that is not running. */
export function createConnection() {
  const socket = Object.assign(new EventEmitter(), { setTimeout() {}, destroy() {} })
  const refused = Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' })
  queueMicrotask(() => socket.emit('error', refused))
  return socket
}
export const isIP = unavailable('net.isIP')
export class BlockList {
  addSubnet() {}
  addAddress() {}
  addRange() {}
  check = unavailable('net.BlockList.check')
}
export const createRequire = unavailable('module.createRequire')
export const fileURLToPath = (url: string | URL): string =>
  decodeURIComponent(new URL(url).pathname)
export const pathToFileURL = (path: string): URL => new URL(`file://${encodeURI(path)}`)
export class StringDecoder {
  private decoder = new TextDecoder()
  write(chunk: Uint8Array) {
    return this.decoder.decode(chunk, { stream: true })
  }
  end() {
    return this.decoder.decode()
  }
}
export const inherits = (child: { prototype: object }, parent: { prototype: object }): void =>
  void Object.setPrototypeOf(child.prototype, parent.prototype)
export const deprecate = <T>(fn: T): T => fn
export const promisify =
  (fn: (...args: unknown[]) => void) =>
  (...args: unknown[]) =>
    new Promise((resolve, reject) =>
      fn(...args, (e: unknown, v: unknown) => (e ? reject(e) : resolve(v))),
    )
export const ok = (value: unknown, message = 'assertion failed'): void => {
  if (!value) throw new Error(message)
}
export const inspect = (value: unknown): string => String(value)
const TextDecoderGlobal = globalThis.TextDecoder
export { TextDecoderGlobal as TextDecoder }
export const setImmediate = (fn: () => void) => setTimeout(fn, 0)
export default {
  EventEmitter,
  StringDecoder,
  inherits,
  deprecate,
  promisify,
  inspect,
  ok,
  setImmediate,
  TextDecoder: TextDecoderGlobal,
  fileURLToPath,
  pathToFileURL,
}
