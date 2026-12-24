/** `node:stream` as a base class only: pngjs derives from it, nothing here is piped. */
import EventEmitter from 'events'

const missing = (name: string) => (): never => {
  throw new Error(`${name} is not available in the browser`)
}
export class Stream extends EventEmitter {}
export class Readable extends Stream {
  static from = missing('stream.Readable.from')
  static toWeb = missing('stream.Readable.toWeb')
}
export class Writable extends Stream {}
export class Transform extends Stream {}
export class PassThrough extends Stream {}
export default Object.assign(Stream, { Stream, Readable, Writable, Transform, PassThrough })
