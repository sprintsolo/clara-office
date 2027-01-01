import { LeftoverError } from '../area'
import { STANDARD_STRINGS, standardName, type NameOfCode } from './names'
import type { Range } from '../text-ranges'
import { u16, u16s } from './sfnt'

type Index = { items: Buffer[]; starts: number[]; end: number }
type Dict = ReadonlyMap<number, { value: number; at: number }[]>

/** Adobe Technical Note 5176, tables 9, 10 and 23. */
const OP = {
  charset: 15,
  Encoding: 16,
  CharStrings: 17,
  Private: 18,
  ROS: 1230,
  FDArray: 1236,
  FDSelect: 1237,
}
const TEXTS = [0, 1, 2, 3, 4, 1200, 1221, 1222, 1238]
const NAMES_STRINGS = [...TEXTS, OP.ROS]
const OWN_STRINGS = STANDARD_STRINGS.length
const [ESCAPE, SHORT, LONG, REAL] = [12, 28, 29, 30]

function indexAt(cff: Buffer, at: number): Index {
  const count = u16(cff, at)
  if (!count) return { items: [], starts: [], end: at + 2 }
  const size = cff[at + 2]!
  const data = at + 2 + (count + 1) * size
  const ends = Array.from({ length: count + 1 }, (_, index) => {
    const place = at + 3 + index * size
    return data + cff.subarray(place, place + size).reduce((sum, byte) => sum * 256 + byte, 0)
  })
  const starts = ends.slice(0, -1)
  return {
    items: starts.map((start, index) => cff.subarray(start, ends[index + 1])),
    starts,
    end: ends[count]!,
  }
}

function writtenIndex(items: readonly Buffer[]): Buffer {
  if (!items.length) return u16s(0)
  let end = 1
  const offsets = [end, ...items.map((item) => (end += item.length))]
  const table = Buffer.alloc(4 * offsets.length)
  offsets.forEach((offset, index) => table.writeUInt32BE(offset, 4 * index))
  return Buffer.concat([u16s(items.length), Buffer.of(4), table, ...items])
}

function dictIn(cff: Buffer, start: number, end: number): Dict {
  const dict = new Map<number, { value: number; at: number }[]>()
  let operands: { value: number; at: number }[] = []
  for (let at = start; at < end;) {
    const byte = cff[at]!
    if (byte < SHORT) {
      dict.set(byte === ESCAPE ? 1200 + cff[at + 1]! : byte, operands)
      operands = []
      at += byte === ESCAPE ? 2 : 1
      continue
    }
    let [value, length] = [NaN, 1]
    if (byte === SHORT) [value, length] = [cff.readInt16BE(at + 1), 3]
    else if (byte === LONG) [value, length] = [cff.readInt32BE(at + 1), 5]
    else if (byte === REAL) {
      while (at + length < end && (cff[at + length]! & 0xf) !== 0xf) length++
      length++
    } else if (byte < 247) value = byte - 139
    else
      [value, length] = [
        byte < 251
          ? (byte - 247) * 256 + cff[at + 1]! + 108
          : -(byte - 251) * 256 - cff[at + 1]! - 108,
        2,
      ]
    operands.push({ value, at })
    at += length
  }
  return dict
}

type Table<T> = { entries: T; start: number; end: number }

function charsetIn(
  cff: Buffer,
  offset: number,
  glyphs: number,
  isCidKeyed: boolean,
): Table<number[]> {
  if (offset < 3) {
    if (offset > 0 && !isCidKeyed)
      throw new LeftoverError(
        'A font has the glyph names of an expert font, which cannot be told',
        [],
      )
    return { entries: Array.from({ length: glyphs }, (_, glyph) => glyph), start: 0, end: 0 }
  }
  const charset = [0]
  const format = cff[offset]!
  const size = format === 0 ? 2 : format === 1 ? 3 : 4
  let at = offset + 1
  for (; charset.length < glyphs && at < cff.length; at += size) {
    const more = format === 0 ? 0 : format === 1 ? cff[at + 2]! : u16(cff, at + 2)
    for (let index = 0; index <= more && charset.length < glyphs; index++)
      charset.push(u16(cff, at) + index)
  }
  return { entries: charset, start: offset, end: at }
}

export type Cff = {
  glyphs: number
  isCidKeyed: boolean
  charset: readonly number[]
  names: readonly string[]
  encoding?: ReadonlyMap<number, number>
  nameOfCode?: NameOfCode
}
type Parts = Cff & {
  top: Dict
  strings: Index
  stringsAt: number
  outlines: Index
  tables: readonly Table<unknown>[]
}

function encodingIn(
  cff: Buffer,
  offset: number,
  charset: readonly number[],
): Table<Map<number, number>> {
  const codes = new Map<number, number>()
  const [format, count] = [cff[offset]! & 0x7f, cff[offset + 1]!]
  let at = offset + 2
  let glyph = 1
  for (let index = 0; index < count; index++, at += format ? 2 : 1)
    for (let more = 0; more <= (format ? cff[at + 1]! : 0); more++)
      codes.set(cff[at]! + more, glyph++)
  if (cff[offset]! & 0x80) {
    const more = cff[at++]!
    for (let index = 0; index < more; index++, at += 3)
      codes.set(cff[at]!, charset.indexOf(u16(cff, at + 1)))
  }
  return { entries: codes, start: offset, end: at }
}

function partsOf(cff: Buffer): Parts {
  const tops = indexAt(cff, indexAt(cff, cff[2]!).end)
  if (tops.items.length !== 1) throw new LeftoverError('A font program cannot be read', [])
  const top = dictIn(cff, tops.starts[0]!, tops.starts[0]! + tops.items[0]!.length)
  const strings = indexAt(cff, tops.end)
  const first = (operator: number) => top.get(operator)?.[0]?.value ?? 0
  const isCidKeyed = top.has(OP.ROS)
  const outlines = indexAt(cff, first(OP.CharStrings))
  const glyphs = outlines.items.length
  const listed = charsetIn(cff, first(OP.charset), glyphs, isCidKeyed)
  const charset = listed.entries
  const names = isCidKeyed
    ? []
    : charset.map(
        (sid) =>
          STANDARD_STRINGS[sid] ?? strings.items[sid - OWN_STRINGS]?.toString('latin1') ?? '',
      )
  const kind = first(OP.Encoding)
  const encoded = !isCidKeyed && kind > 1 ? encodingIn(cff, kind, charset) : undefined
  const encoding = encoded?.entries
  const nameOfCode: NameOfCode | undefined = encoding
    ? (code) => names[encoding.get(code) ?? -1]
    : kind === 0 && !isCidKeyed
      ? standardName
      : undefined
  return {
    glyphs,
    isCidKeyed,
    charset,
    names,
    encoding,
    nameOfCode,
    top,
    strings,
    stringsAt: tops.end,
    outlines,
    tables: [listed, ...(encoded ? [encoded] : [])],
  }
}

export const cffIn = (cff: Buffer): Cff => partsOf(cff)

const dictsAt = (cff: Buffer, { items, starts }: Index): Dict[] =>
  items.map((item, index) => dictIn(cff, starts[index]!, starts[index]! + item.length))
const dictsUnder = (cff: Buffer, top: Dict): Dict[] =>
  dictsAt(cff, indexAt(cff, top.get(OP.FDArray)?.[0]?.value ?? cff.length))

export function textsIn(cff: Buffer): Range[] {
  const called = indexAt(cff, cff[2]!)
  const tops = indexAt(cff, called.end)
  const strings = indexAt(cff, tops.end)
  const placesIn = ({ items, starts }: Index) =>
    items.map((item, index) => ({ start: starts[index]!, end: starts[index]! + item.length }))
  const places = placesIn(strings)
  const dicts = dictsAt(cff, tops).flatMap((top) => [top, ...dictsUnder(cff, top)])
  const said = dicts.flatMap((dict) =>
    TEXTS.flatMap((operator) => places[(dict.get(operator)?.[0]?.value ?? 0) - OWN_STRINGS] ?? []),
  )
  return [...placesIn(called), ...said]
}

const END = 14
/** iText leaves the glyph for unknown letters without any outline, and HarfBuzz does not go on from there. */
export function withGlyphForUnknown(cff: Buffer): Buffer {
  const { outlines, top } = partsOf(cff)
  const place = top.get(OP.CharStrings)?.[0]?.at
  if (outlines.items[0]?.length || !place || cff[place] !== LONG) return cff
  const font = Buffer.concat([cff, writtenIndex([Buffer.of(END), ...outlines.items.slice(1)])])
  font.writeInt32BE(cff.length, place + 1)
  return font
}

/** A letter with an accent finds its two parts by their names, so what is not empty keeps its name too. */
export function withoutNamesOfEmpty(cff: Buffer, drawn: ReadonlySet<number>): Buffer {
  const { outlines, top, strings, stringsAt, charset, encoding, isCidKeyed, tables } = partsOf(cff)
  const kept = new Set(
    outlines.items.flatMap((outline, glyph) =>
      glyph && (drawn.has(glyph) || outline.length > 1) ? [glyph] : [],
    ),
  )
  const dicts = [top, ...dictsUnder(cff, top)]

  const glyphNames = charset.map((name, glyph) => (kept.has(glyph) ? name : 0))
  const used = new Set(isCidKeyed ? [] : glyphNames)
  for (const dict of dicts)
    for (const operator of NAMES_STRINGS)
      for (const { value } of dict.get(operator) ?? []) used.add(value)
  const left = writtenIndex(
    strings.items.map((item, index) => (used.has(index + OWN_STRINGS) ? item : Buffer.alloc(0))),
  )

  const moved = left.length - (strings.end - stringsAt)
  const font = Buffer.from(cff)
  for (const { start, end } of tables) font.fill(0, start, end)
  const set = (operand: { at: number } | undefined, value: number) => {
    if (!operand) return
    if (font[operand.at] !== LONG)
      throw new LeftoverError('The names in a font program cannot be taken out', [])
    font.writeInt32BE(value, operand.at + 1)
  }
  for (const dict of dicts) {
    for (const operator of [OP.CharStrings, OP.FDArray, OP.FDSelect]) {
      const operand = dict.get(operator)?.[0]
      set(operand, (operand?.value ?? 0) + moved)
    }
    const place = dict.get(OP.Private)?.[1]
    set(place, (place?.value ?? 0) + moved)
  }

  const charsetAt = cff.length + moved
  const newCharset = Buffer.concat([Buffer.of(0), u16s(...glyphNames.slice(1))])
  const codes = [...(encoding ?? [])].filter(([, glyph]) => kept.has(glyph))
  const named = top.get(OP.charset)?.[0]
  if (named && named.value > 2) set(named, charsetAt)
  if (encoding) set(top.get(OP.Encoding)![0], charsetAt + newCharset.length)
  return Buffer.concat([
    font.subarray(0, stringsAt),
    left,
    font.subarray(strings.end),
    newCharset,
    Buffer.of(0x80, 0, codes.length),
    ...codes.map(([code, glyph]) => Buffer.concat([Buffer.of(code), u16s(charset[glyph]!)])),
  ])
}
