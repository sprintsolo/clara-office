/** Node's own UTF-8 conversion is native. The `buffer` package makes an array with an element for each character. */
import { Buffer } from 'buffer'

const decoder = new TextDecoder('utf-8', { ignoreBOM: true })
const encoder = new TextEncoder()
const { from } = Buffer
const { toString, write } = Buffer.prototype
const isUtf8 = (encoding: unknown) => !encoding || /^utf-?8$/i.test(String(encoding))

function fromText(...all: unknown[]): Buffer {
  const [text, encoding] = all
  if (typeof text !== 'string' || !isUtf8(encoding))
    return (from as (...all: unknown[]) => Buffer)(...all)
  const { buffer, byteOffset, byteLength } = encoder.encode(text)
  return from(buffer, byteOffset, byteLength)
}
Buffer.from = fromText as typeof from

Buffer.prototype.toString = function (
  this: Buffer,
  encoding?: BufferEncoding,
  start = 0,
  end = this.length,
) {
  if (!isUtf8(encoding)) return toString.call(this, encoding, start, end)
  return decoder.decode(this.subarray(Math.max(0, start), Math.max(0, end)))
}

type WriteArguments = [offset?: unknown, length?: unknown, encoding?: unknown]
function placeOf([offset, length, encoding]: WriteArguments) {
  if (offset === undefined) return { offset: 0 }
  if (typeof offset === 'string' && length === undefined) return { offset: 0, encoding: offset }
  if (typeof length === 'string') return { offset, encoding: length }
  return { offset, length, encoding }
}
const isCount = (value: unknown): value is number => Number.isInteger(value) && Number(value) >= 0
function writeText(this: Buffer, text: string, ...rest: WriteArguments): number {
  const { offset, length = this.length, encoding } = placeOf(rest)
  if (!isUtf8(encoding) || !isCount(offset) || !isCount(length) || offset > this.length)
    return (write as typeof writeText).call(this, text, ...rest)
  return encoder.encodeInto(text, this.subarray(offset, offset + length)).written
}
Buffer.prototype.write = writeText as typeof write
