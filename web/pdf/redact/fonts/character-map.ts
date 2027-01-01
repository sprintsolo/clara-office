import { PDFDict, PDFName, PDFStream } from 'pdf-lib'
import { at } from '../../compose/objects'
import { isContentText, operationsIn, unpacked, type Operand } from '../content'

export type Codes = { low: number; high: number; length: number }
export type CharacterMap = {
  spaces: Codes[]
  cids: (Codes & { first: number })[]
  texts: (Codes & { text: Uint8Array | readonly Operand[] })[]
  base?: string
}

export const numberIn = (bytes: Uint8Array): number =>
  bytes.reduce((number, byte) => number * 256 + byte, 0)
export const bytesOf = (number: number, length: number): Uint8Array =>
  Uint8Array.from({ length }, (_, index) => Math.floor(number / 256 ** (length - 1 - index)) % 256)

const codesFrom = (low: Operand | undefined, high: Operand | undefined): Codes | undefined =>
  isContentText(low) && isContentText(high)
    ? { low: numberIn(low.bytes), high: numberIn(high.bytes), length: low.bytes.length }
    : undefined

function* inGroupsOf(size: number, operands: readonly Operand[]): Generator<readonly Operand[]> {
  for (let index = 0; index + size <= operands.length; index += size)
    yield operands.slice(index, index + size)
}

/** ISO 32000-2, 9.7.5.4 and 9.10.3. */
export function characterMapIn(stream: PDFStream): CharacterMap {
  const map: CharacterMap = { spaces: [], cids: [], texts: [] }
  const above = at(stream.dict, 'UseCMap')
  if (above instanceof PDFStream && above !== stream) Object.assign(map, characterMapIn(above))
  if (above instanceof PDFName) map.base = above.decodeText()
  for (const { operator, operands } of operationsIn(unpacked(stream))) {
    if (operator === 'endcodespacerange') {
      for (const [low, high] of inGroupsOf(2, operands)) {
        const codes = codesFrom(low, high)
        if (codes) map.spaces.push(codes)
      }
    } else if (operator === 'endcidrange' || operator === 'endbfrange') {
      for (const [low, high, to] of inGroupsOf(3, operands)) {
        const codes = codesFrom(low, high)
        if (codes && typeof to === 'number') map.cids.push({ ...codes, first: to })
        if (codes && isContentText(to)) map.texts.push({ ...codes, text: to.bytes })
        if (codes && Array.isArray(to)) map.texts.push({ ...codes, text: to })
      }
    } else if (operator === 'endcidchar' || operator === 'endbfchar') {
      for (const [code, to] of inGroupsOf(2, operands)) {
        const codes = codesFrom(code, code)
        if (codes && typeof to === 'number') map.cids.push({ ...codes, first: to })
        if (codes && isContentText(to)) map.texts.push({ ...codes, text: to.bytes })
      }
    } else if (operator === 'usecmap' && operands[0] instanceof PDFName)
      map.base ??= operands[0].decodeText()
  }
  return map
}

const has = (code: number) => (codes: Codes) => code >= codes.low && code <= codes.high

export function cidIn(map: CharacterMap, code: number): number | undefined {
  const range = map.cids.findLast(has(code))
  return range && range.first + code - range.low
}

/** Some maps have the first letters of Unicode in one byte, where two belong. */
const asText = (text: Uint8Array) => (text.length === 1 ? Uint8Array.of(0, text[0]!) : text)

export function textIn(
  map: CharacterMap,
  code: number,
): { length: number; text: Uint8Array } | undefined {
  const range = map.texts.findLast(has(code))
  if (!range) return undefined
  const { text, low, length } = range
  if (Array.isArray(text)) {
    const own = text[code - low] as Operand | undefined
    return isContentText(own) ? { length, text: asText(own.bytes) } : undefined
  }
  const first = asText(text as Uint8Array)
  const counted = Math.min(2, first.length)
  const last = numberIn(first.subarray(first.length - counted)) + code - low
  return {
    length,
    text: Buffer.concat([first.subarray(0, first.length - counted), bytesOf(last, counted)]),
  }
}

const MOST_IN_A_BLOCK = 100
const hex = (bytes: Uint8Array) => `<${Buffer.from(bytes).toString('hex')}>`

function blocks(kind: string, lines: readonly string[]): string[] {
  return Array.from({ length: Math.ceil(lines.length / MOST_IN_A_BLOCK) }, (_, index) => {
    const some = lines.slice(index * MOST_IN_A_BLOCK, (index + 1) * MOST_IN_A_BLOCK)
    return `${some.length} begin${kind}\n${some.join('\n')}\nend${kind}`
  })
}

type Written = {
  name: string
  base?: string
  isVertical?: boolean
  spaces: readonly Codes[]
  cids?: readonly { code: number; length: number; cid: number }[]
  texts?: readonly { code: number; length: number; text: Uint8Array }[]
}

export function writtenMap({
  name,
  base,
  isVertical,
  spaces,
  cids = [],
  texts = [],
}: Written): string {
  const ends = spaces.map(
    ({ low, high, length }) => `${hex(bytesOf(low, length))} ${hex(bytesOf(high, length))}`,
  )
  return [
    '/CIDInit /ProcSet findresource begin',
    '12 dict begin',
    'begincmap',
    ...(base ? [`/${base} usecmap`] : []),
    '/CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> def',
    `/CMapName /${name} def`,
    `/CMapType ${cids.length ? 1 : 2} def`,
    ...(isVertical ? ['/WMode 1 def'] : []),
    ...blocks('codespacerange', ends),
    ...blocks(
      'cidchar',
      cids.map(({ code, length, cid }) => `${hex(bytesOf(code, length))} ${cid}`),
    ),
    ...blocks(
      'bfchar',
      texts.map(({ code, length, text }) => `${hex(bytesOf(code, length))} ${hex(text)}`),
    ),
    'endcmap',
    'CMapName currentdict /CMap defineresource pop',
    'end',
    'end',
  ].join('\n')
}

export type CodesOfFont = {
  lengthAt(bytes: Uint8Array, index: number): number
  bytesOf(code: number): Uint8Array
  cidOf?(code: number): number | undefined
  map?: CharacterMap
}

/** The maps of the PDF standard (ISO 32000-2, table 116) whose codes are not all of two bytes, by their names. */
function lengthInStandardMap(name: string, bytes: Uint8Array, index: number): number {
  const [first, second] = [bytes[index]!, bytes[index + 1] ?? 0]
  if (/^(Identity|H$|V$)|UCS2/.test(name)) return 2
  if (name.includes('UTF16')) return first >= 0xd8 && first <= 0xdb ? 4 : 2
  if (name.includes('UTF32')) return 4
  if (first <= 0x80 || first === 0xff) return 1
  if (name.includes('RKSJ')) return first >= 0xa0 && first <= 0xdf ? 1 : 2
  if (name.startsWith('GBK2K') && second >= 0x30 && second <= 0x39) return 4
  return name.startsWith('CNS-EUC') && first === 0x8e ? 4 : 2
}

function codesOfMap(map: CharacterMap): CodesOfFont {
  const { base, spaces } = map
  const isIdentity = !base || base.startsWith('Identity')
  const cidOf = (code: number) => cidIn(map, code) ?? (base ? code : undefined)
  const lengths = [...new Set(spaces.map(({ length }) => length))].sort((a, b) => a - b)
  const [only = 2] = lengths
  const isIn = (bytes: Uint8Array) => (space: Codes) =>
    space.length === bytes.length &&
    [bytesOf(space.low, space.length), bytesOf(space.high, space.length)].every((end, isHigh) =>
      end.every((byte, index) => (isHigh ? bytes[index]! <= byte : bytes[index]! >= byte)),
    )
  const fits = (bytes: Uint8Array) => spaces.some(isIn(bytes))
  return {
    map,
    ...(isIdentity ? { cidOf } : {}),
    lengthAt: (bytes, index) =>
      lengths.length < 2
        ? only
        : (lengths.find((length) => fits(bytes.subarray(index, index + length))) ?? 1),
    bytesOf: (code) => {
      const length = lengths.find((each) => code < 256 ** each && fits(bytesOf(code, each)))
      return bytesOf(code, length ?? only)
    },
  }
}

export function codesOfFont(font: PDFDict): CodesOfFont {
  if (at(font, 'Subtype') !== PDFName.of('Type0'))
    return { lengthAt: () => 1, bytesOf: (code) => bytesOf(code, 1) }
  const encoding = at(font, 'Encoding')
  if (encoding instanceof PDFStream) return codesOfMap(characterMapIn(encoding))
  const name = encoding instanceof PDFName ? encoding.decodeText() : 'Identity-H'
  return {
    lengthAt: (bytes, index) => lengthInStandardMap(name, bytes, index),
    bytesOf: (code) => {
      const shortest = [1, 2, 4].find(
        (length) =>
          code < 256 ** length && lengthInStandardMap(name, bytesOf(code, length), 0) === length,
      )
      return bytesOf(code, shortest ?? 2)
    },
    ...(name.startsWith('Identity') ? { cidOf: (code: number) => code } : {}),
  }
}
