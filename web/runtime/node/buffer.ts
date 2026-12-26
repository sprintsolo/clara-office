/** Node's own UTF-8 conversion is native. The `buffer` package makes an array with an element for each character. */
import { Buffer } from 'buffer'

const decoder = new TextDecoder('utf-8', { ignoreBOM: true })
const encoder = new TextEncoder()
const { toString, write } = Buffer.prototype
const isUtf8 = (encoding: unknown) => !encoding || /^utf-?8$/i.test(String(encoding))

Buffer.prototype.toString = function (
  this: Buffer,
  encoding?: BufferEncoding,
  start = 0,
  end = this.length,
) {
  if (!isUtf8(encoding)) return toString.call(this, encoding, start, end)
  return decoder.decode(this.subarray(Math.max(0, start), Math.max(0, end)))
}

type WriteArguments = [offset?: number | string, length?: number | string, encoding?: string]
function writeText(this: Buffer, text: string, ...rest: WriteArguments): number {
  const encoding = rest.find((argument) => typeof argument === 'string')
  const [offset = 0, length = this.length] = rest.filter((argument) => typeof argument === 'number')
  if (!isUtf8(encoding) || offset < 0 || offset > this.length || length < 0)
    return (write as typeof writeText).call(this, text, ...rest)
  return encoder.encodeInto(text, this.subarray(offset, offset + length)).written
}
Buffer.prototype.write = writeText as typeof write
