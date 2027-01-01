import { PDFName } from 'pdf-lib'
import { name } from '../compose/objects'
import '../names'

export type ContentText = {
  bytes: Uint8Array
  start: number
  end: number
  isComment?: true
  isSpoken?: true
}
export type Operand =
  number | boolean | null | PDFName | ContentText | Operand[] | Map<string, Operand>
export const isContentText = (operand: Operand | undefined): operand is ContentText =>
  typeof operand === 'object' && operand !== null && 'bytes' in operand

const OPERATORS = new Set(
  (
    'b B b* B* BDC BI BMC BT BX c cm CS cs d d0 d1 Do DP EI EMC ET EX f F f* G g gs h i ID j J K k l m M MP n ' +
    'q Q re RG rg ri s S SC sc SCN scn sh T* Tc Td TD Tf Tj TJ TL Tm Tr Ts Tw Tz v w W W* y'
  ).split(' '),
)
const WORDS = new Map<string, Operand>([
  ['true', true],
  ['false', false],
  ['null', null],
])

const code = (sign: string) => sign.charCodeAt(0)
const SPACES = new Set([0, 9, 10, 12, 13, 32])
const DELIMITERS = new Set(Array.from('()<>[]{}/%', code))
export const LINE_FEED = 10
const [RETURN, BACKSLASH] = [13, code('\\')]
const ESCAPES = new Map(
  Object.entries({ n: 10, r: 13, t: 9, b: 8, f: 12 }).map(([sign, byte]) => [code(sign), byte]),
)

type Token =
  | { value: Operand; start: number }
  | { word: string; start: number }
  | { closes: ']' | '>>'; start: number }

const isRegular = (byte: number | undefined) =>
  byte !== undefined && !SPACES.has(byte) && !DELIMITERS.has(byte)

function operatorAtStartOf(word: string): string {
  for (let length = word.length - 1; length > 0; length--) {
    const [first, rest] = [word.slice(0, length), word.slice(length)]
    if (OPERATORS.has(first) && (/^[\d.+-]/.test(rest) || OPERATORS.has(rest))) return first
  }
  return word
}

export class Reader {
  at = 0
  readonly comments: ContentText[] = []

  constructor(readonly content: Uint8Array) {}

  private skipSpaces(): void {
    for (; this.at < this.content.length; this.at++) {
      const byte = this.content[this.at]!
      if (byte === code('%')) this.skipComment()
      else if (!SPACES.has(byte)) return
    }
  }

  private skipComment(): void {
    const start = this.at
    while (this.at < this.content.length && !this.isLineEnd(this.at)) this.at++
    const bytes = this.content.subarray(start, this.at)
    this.comments.push({ bytes, start, end: this.at, isComment: true })
  }

  private isLineEnd(at: number): boolean {
    return this.content[at] === LINE_FEED || this.content[at] === RETURN
  }

  private regularRun(from: number): string {
    let run = ''
    for (let at = from; isRegular(this.content[at]); at++)
      run += String.fromCharCode(this.content[at]!)
    return run
  }

  next(): Token | undefined {
    for (;;) {
      this.skipSpaces()
      const start = this.at
      const byte = this.content[start]
      if (byte === undefined) return undefined
      const sign = String.fromCharCode(byte)
      const isDouble = this.content[start + 1] === byte
      if (sign === '(') return { value: this.literalText(), start }
      if (sign === '/') {
        const written = this.regularRun(start + 1)
        this.at += written.length + 1
        return { value: name(written), start }
      }
      if (sign === '[') {
        this.at++
        return { value: this.until(']'), start }
      }
      if (sign === '<' && isDouble) {
        this.at += 2
        return { value: this.dictionary(), start }
      }
      if (sign === '<') return { value: this.hexText(), start }
      if (sign === ']' || (sign === '>' && isDouble)) {
        const closes = sign === ']' ? ']' : '>>'
        this.at += closes.length
        return { closes, start }
      }
      if (isRegular(byte)) return this.word(start)
      this.at++
    }
  }

  private word(start: number): Token {
    const run = this.regularRun(start)
    const digits = /^[\d.+-]+/.exec(run)?.[0]
    if (digits) {
      this.at += digits.length
      return { value: Number(/^[+-]?(\d+\.?\d*|\.\d+)/.exec(digits)?.[0] ?? 0), start }
    }
    const constant = WORDS.get(run)
    const word = OPERATORS.has(run) ? run : operatorAtStartOf(run)
    this.at += constant === undefined ? word.length : run.length
    return constant === undefined ? { word, start } : { value: constant, start }
  }

  private until(sign: ']' | '>>'): Operand[] {
    const items: Operand[] = []
    for (let token = this.next(); token; token = this.next()) {
      if ('closes' in token && token.closes === sign) break
      if ('value' in token) items.push(token.value)
    }
    return items
  }

  private dictionary(): Map<string, Operand> {
    return pairsIn(this.until('>>'))
  }

  private literalText(): ContentText {
    const start = this.at++
    const bytes: number[] = []
    for (let depth = 1; this.at < this.content.length; this.at++) {
      const byte = this.content[this.at]!
      if (byte === BACKSLASH) {
        this.at++
        const escaped = this.escaped()
        if (escaped !== undefined) bytes.push(escaped)
        continue
      }
      if (byte === code('(')) depth++
      if (byte === code(')') && --depth === 0) break
      bytes.push(byte)
    }
    this.at = Math.min(this.at + 1, this.content.length)
    return { bytes: Uint8Array.from(bytes), start, end: this.at }
  }

  private escaped(): number | undefined {
    const byte = this.content[this.at]
    if (byte === undefined) return undefined
    if (byte === RETURN && this.content[this.at + 1] === LINE_FEED) this.at++
    if (this.isLineEnd(this.at)) return undefined
    const octal = /^[0-7]{1,3}/.exec(
      String.fromCharCode(...this.content.subarray(this.at, this.at + 3)),
    )?.[0]
    if (!octal) return ESCAPES.get(byte) ?? byte
    this.at += octal.length - 1
    return parseInt(octal, 8) & 0xff
  }

  private hexText(): ContentText {
    const start = this.at
    const close = this.content.indexOf(code('>'), start)
    this.at = close < 0 ? this.content.length : close + 1
    const inside = Buffer.from(this.content.subarray(start + 1, this.at)).toString('latin1')
    const digits = inside.replace(/[^\da-f]/gi, '')
    const bytes = Uint8Array.from(Buffer.from(digits.length % 2 ? `${digits}0` : digits, 'hex'))
    return { bytes, start, end: this.at }
  }

  inlineImage(): Map<string, Operand> {
    const items: Operand[] = []
    for (let token = this.next(); token; token = this.next()) {
      if ('word' in token && token.word === 'ID') break
      if ('value' in token) items.push(token.value)
    }
    const about = pairsIn(items)
    const data = this.at + (SPACES.has(this.content[this.at] ?? -1) ? 1 : 0)
    const length = lengthOfData(about)
    this.at = (length && this.endOfImage(data + length, 2)) || this.findEndOfImage(data)
    return about
  }

  private endOfImage(from: number, mostSpaces = 0): number | undefined {
    let end = from
    while (end - from < mostSpaces && SPACES.has(this.content[end] ?? -1)) end++
    const isEnd =
      this.content[end] === code('E') &&
      this.content[end + 1] === code('I') &&
      !isRegular(this.content[end + 2])
    return isEnd ? end + 2 : undefined
  }

  private findEndOfImage(data: number): number {
    let first: number | undefined
    for (let index = data; index < this.content.length; index++) {
      if (index > data && !SPACES.has(this.content[index - 1]!)) continue
      const end = this.endOfImage(index)
      if (!end) continue
      if (this.isContentAfter(end)) return end
      first ??= end
    }
    return first ?? this.content.length
  }

  private isContentAfter(end: number): boolean {
    const after = new Reader(this.content.subarray(end, end + 64))
    const token = after.next()
    return !token || !('word' in token) || OPERATORS.has(token.word)
  }
}

function pairsIn(items: readonly Operand[]): Map<string, Operand> {
  const pairs = new Map<string, Operand>()
  for (let index = 0; index + 1 < items.length; index += 2) {
    const key = items[index]
    if (key instanceof PDFName) pairs.set(key.decodeText(), items[index + 1]!)
  }
  return pairs
}

const COMPONENTS = new Map(
  Object.entries({ G: 1, DeviceGray: 1, RGB: 3, DeviceRGB: 3, CMYK: 4, DeviceCMYK: 4 }),
)

function lengthOfData(about: ReadonlyMap<string, Operand>): number | undefined {
  const entry = (short: string, long: string) => about.get(short) ?? about.get(long)
  const given = entry('L', 'Length')
  if (typeof given === 'number') return given
  const [width, height] = [entry('W', 'Width'), entry('H', 'Height')]
  if (entry('F', 'Filter') || typeof width !== 'number' || typeof height !== 'number') return
  const space = entry('CS', 'ColorSpace')
  const isMask = entry('IM', 'ImageMask') === true
  const components =
    isMask || Array.isArray(space)
      ? 1
      : space instanceof PDFName && COMPONENTS.get(space.decodeText())
  const bits = isMask ? 1 : entry('BPC', 'BitsPerComponent')
  if (!components || typeof bits !== 'number') return
  return Math.ceil((width * components * bits) / 8) * height
}
