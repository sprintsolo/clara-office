/** `node:stream`: a base class for pngjs, and a source of chunks for ../stub/jszip.ts. */
import EventEmitter from 'events'
import { unavailable } from '../unavailable'

export class Stream extends EventEmitter {}
export class Readable extends Stream {
  private chunks: Iterable<Uint8Array> = []
  static from(chunks: Iterable<Uint8Array>): Readable {
    return Object.assign(new Readable(), { chunks })
  }
  [Symbol.iterator](): Iterator<Uint8Array> {
    return this.chunks[Symbol.iterator]()
  }
  static toWeb = unavailable('stream.Readable.toWeb')
}
export class Writable extends Stream {}
export class Transform extends Stream {}
export class PassThrough extends Stream {}
export default Object.assign(Stream, { Stream, Readable, Writable, Transform, PassThrough })
