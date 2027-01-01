import { name } from '../compose/objects'
import { COMMON_NAMES } from './common-names'
import { Finder } from './finder'
import { withGivenBlanked } from './markup'
import { patternOfRun } from './words'

const MARKS = Buffer.from('<>')
const KEY_BYTES = 4
const FEWEST_BYTES = 8
const [HASH, TABLE_BITS] = [0x9e3779b1, 20]

type Way = {
  unit: number
  write(text: string): Buffer
  read(bytes: Buffer): string
  fromHalfALetterBefore?: Way
}
const wayOf = (code: 'utf8' | 'utf16le' | 'latin1', unit: number): Way => ({
  unit,
  write: (text) => Buffer.from(text, code),
  read: (bytes) => bytes.toString(code),
})
const UTF_16 = wayOf('utf16le', 2)
const BIG_ENDIAN: Way = {
  unit: 2,
  write: (text) => UTF_16.write(text).swap16(),
  read: (bytes) => UTF_16.read(Buffer.from(bytes).swap16()),
}
const LITTLE_ENDIAN: Way = { ...UTF_16, fromHalfALetterBefore: BIG_ENDIAN }
const LATIN = wayOf('latin1', 1)
const PLAIN = [wayOf('utf8', 1), LITTLE_ENDIAN, BIG_ENDIAN]

const HEXADECIMAL = /^[\da-f]+$/i
const inDigits = ({ unit, write, read, fromHalfALetterBefore }: Way, isUpper: boolean): Way => ({
  unit: 2 * unit,
  fromHalfALetterBefore: fromHalfALetterBefore && inDigits(fromHalfALetterBefore, isUpper),
  write: (text) => {
    const digits = write(text).toString('hex')
    return Buffer.from(isUpper ? digits.toUpperCase() : digits)
  },
  read: (bytes) => {
    const letters = bytes.toString('latin1').match(new RegExp(`[^]{${2 * unit}}`, 'g'))!
    return read(
      Buffer.concat(
        letters.map((each) => (HEXADECIMAL.test(each) ? Buffer.from(each, 'hex') : write(' '))),
      ),
    )
  },
})

function waysToWrite(text: string): Way[] {
  const ways = /^[\0-\xff]*$/.test(text) ? [...PLAIN, LATIN] : PLAIN
  return ways.flatMap((way) => [way, inDigits(way, false), inDigits(way, true)])
}

const REGULAR = /[^\0\t\n\f\r ()<>[\]{}/%]/
const isRegular = (byte: number | undefined) =>
  byte !== undefined && REGULAR.test(String.fromCharCode(byte))

export function areInCommonName(bytes: Uint8Array, from: number, to: number): boolean {
  let [start, end] = [from, to]
  while (isRegular(bytes[start - 1])) start--
  while (isRegular(bytes[end])) end++
  const written = Buffer.from(bytes.subarray(start - 1, end)).toString('latin1')
  return written.startsWith('/') && COMMON_NAMES.has(name(written.slice(1)).decodeText())
}

const isMark = (byte: number | undefined) => byte === MARKS[0] || byte === MARKS[1]

export function areInMarkup(bytes: Uint8Array, from: number, to: number): boolean {
  let [start, end] = [from - 1, to]
  while (start > 0 && !isMark(bytes[start])) start--
  while (end < bytes.length && !isMark(bytes[end])) end++
  const written = Buffer.from(bytes.subarray(start, end + 1)).toString('latin1')
  return (
    withGivenBlanked(written)
      .slice(from - start, to - start)
      .trim() === ''
  )
}

type Search = (
  bytes: Uint8Array,
  isLeftOut?: (bytes: Uint8Array, from: number, to: number) => boolean,
) => boolean

const LETTERS_BESIDE = 32

const isAt = (all: Buffer, from: number, bytes: Buffer) =>
  from >= 0 && bytes.compare(all, from, Math.min(from + bytes.length, all.length)) === 0

class Written {
  readonly #finder: Finder
  readonly #fromHalfALetterBefore: Buffer | undefined

  constructor(
    text: string,
    private readonly way: Way,
    readonly bytes = way.write(text),
  ) {
    this.#finder = new Finder([patternOfRun(text)])
    this.#fromHalfALetterBefore = way.fromHalfALetterBefore?.write(text)
  }

  standsAsWordAt(all: Buffer, from: number): boolean {
    const { unit, read } = this.way
    if (!isAt(all, from, this.bytes)) return false
    if (this.#fromHalfALetterBefore && isAt(all, from - unit / 2, this.#fromHalfALetterBefore))
      return false
    const to = from + this.bytes.length
    const before = unit * Math.min(LETTERS_BESIDE, Math.floor(from / unit))
    const behind = unit * Math.min(LETTERS_BESIDE, Math.floor((all.length - to) / unit))
    return this.#finder.isIn(read(all.subarray(from - before, to + behind)))
  }
}

export function searchFor(texts: readonly string[]): Search {
  const byStart = new Map<number, Written[]>()
  const mayStart = new Uint8Array(2 ** TABLE_BITS)
  const cellOf = (start: number) => Math.imul(start, HASH) >>> (32 - TABLE_BITS)
  for (const text of new Set(texts))
    for (const way of waysToWrite(text)) {
      const written = new Written(text, way)
      if (written.bytes.length < FEWEST_BYTES) continue
      const start = written.bytes.readUInt32BE(0)
      byStart.set(start, [...(byStart.get(start) ?? []), written])
      mayStart[cellOf(start)] = 1
    }
  return (bytes, isLeftOut = () => false) => {
    if (!byStart.size) return false
    const all = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.length)
    let start = 0
    for (let at = 0; at < all.length; at++) {
      start = ((start << 8) | all[at]!) >>> 0
      if (!mayStart[cellOf(start)] || at < KEY_BYTES - 1) continue
      const from = at - KEY_BYTES + 1
      const isHere = (each: Written) =>
        each.standsAsWordAt(all, from) && !isLeftOut(bytes, from, from + each.bytes.length)
      if (byStart.get(start)?.some(isHere)) return true
    }
    return false
  }
}
