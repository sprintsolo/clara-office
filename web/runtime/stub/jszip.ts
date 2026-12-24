import JSZip from 'jszip-real'
import { Readable } from '../node/stream'

/** The browser build of JSZip has no Node streams; ../node/stream-promises.ts takes its own. */
interface Internal {
  generateInternalStream(options: object): unknown
  generateNodeStream: unknown
  file(name: string, data?: unknown, options?: object): unknown
}
const proto = JSZip.prototype as unknown as Internal
proto.generateNodeStream = function (this: Internal, options: object) {
  return this.generateInternalStream({ ...options, type: 'uint8array' })
}
const { file } = proto
proto.file = function (this: Internal, name: string, ...rest: [data?: unknown, options?: object]) {
  const [data, options] = rest
  return data instanceof Readable
    ? file.call(this, name, Buffer.concat([...data]), options)
    : file.call(this, name, ...rest)
}
export default JSZip
