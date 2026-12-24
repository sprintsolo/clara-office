import JSZip from 'jszip-real'

/** The browser build of JSZip has no Node streams; ../node/stream-promises.ts takes its own. */
interface Internal {
  generateInternalStream(options: object): unknown
  generateNodeStream: unknown
}
const proto = JSZip.prototype as unknown as Internal
proto.generateNodeStream = function (this: Internal, options: object) {
  return this.generateInternalStream({ ...options, type: 'uint8array' })
}
export default JSZip
