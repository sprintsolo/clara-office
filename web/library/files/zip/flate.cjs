const { deflateRawSync, inflateRawSync } = require('node:zlib')
const GenericWorker = require('jszip/lib/stream/GenericWorker')

/** What JSZip has for packed data, with the zlib of Node.js in place of pako. */
class Whole extends GenericWorker {
  given = []
  constructor(name, work) {
    super(name)
    this.work = work
  }
  processChunk({ data, meta }) {
    this.given.push(data)
    this.meta = meta
  }
  flush() {
    super.flush()
    try {
      this.push({ data: this.work(Buffer.concat(this.given)), meta: this.meta })
    } catch (error) {
      this.error(error)
    }
  }
  cleanUp() {
    super.cleanUp()
    this.given = []
  }
}

exports.magic = '\x08\x00'
exports.compressWorker = ({ level }) =>
  new Whole('Deflate', (bytes) => deflateRawSync(bytes, { level: level || -1 }))
exports.uncompressWorker = () => new Whole('Inflate', (bytes) => inflateRawSync(bytes))
