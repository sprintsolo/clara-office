import { LeftoverError } from '../area'
import { STANDARD_STRINGS, standardName, type NameOfCode } from './names'
import type { Range } from '../text-ranges'
import { byNewNumber, type Numbers } from './numbers'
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
  topsAt: number
  topBytes: Range
  strings: Index
  outlines: Index
  privateOf?: Table<number[]>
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

/** Adobe Technical Note 5176, chapter 19. */
function privateOfGlyphsIn(cff: Buffer, offset: number, glyphs: number): Table<number[]> {
  const first = offset + 1
  if (cff[offset] === 0) {
    const end = first + glyphs
    return { entries: [...cff.subarray(first, end)], start: offset, end }
  }
  const ranges = u16(cff, first)
  const entries = Array.from({ length: ranges }, (_, range) => {
    const at = first + 2 + 3 * range
    return Array<number>(u16(cff, at + 3) - u16(cff, at)).fill(cff[at + 2]!)
  }).flat()
  return { entries, start: offset, end: first + 4 + 3 * ranges }
}

function partsOf(cff: Buffer): Parts {
  const topsAt = indexAt(cff, cff[2]!).end
  const tops = indexAt(cff, topsAt)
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
  const selected = top.has(OP.FDSelect)
    ? privateOfGlyphsIn(cff, first(OP.FDSelect), glyphs)
    : undefined
  const outlined = { entries: outlines.items, start: first(OP.CharStrings), end: outlines.end }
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
    topsAt,
    topBytes: { start: tops.starts[0]!, end: tops.starts[0]! + tops.items[0]!.length },
    strings,
    outlines,
    privateOf: selected,
    tables: [listed, encoded, selected, outlined].filter((table) => table !== undefined),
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

export const outlinesIn = (cff: Buffer): readonly Buffer[] => partsOf(cff).outlines.items

export type KeptInCff = {
  glyphs: Numbers
  count: number
  nameOf: (old: number) => string
  /** Whether the numbers that stand in the place of names are now those of the glyphs. */
  haveNewCids: boolean
  /** The old glyph of each new code, when the codes are others now. */
  glyphOfCode?: Numbers
}

const NOTHING = Buffer.of(END)

function without(tables: readonly Range[], from: number, to: number): Range[] {
  const starts = [from, ...tables.map(({ end }) => end)].sort((a, b) => a - b)
  const ends = [...tables.map(({ start }) => start), to].sort((a, b) => a - b)
  return starts
    .map((start, index) => ({ start: Math.max(start, from), end: ends[index]! }))
    .filter(({ start, end }) => end > start)
}

export function withOnly(cff: Buffer, kept: KeptInCff): Buffer {
  const { outlines, top, topsAt, topBytes, strings, ...about } = partsOf(cff)
  const { charset, encoding, isCidKeyed, privateOf, tables } = about
  const dicts = [top, ...dictsUnder(cff, top)]
  const glyphs = byNewNumber(kept.glyphs)
  const listOf = <T>(nothing: T, valueOf: (old: number) => T): T[] => {
    const list = Array<T>(kept.count).fill(nothing)
    for (const [old, now] of glyphs) list[now] = valueOf(old)
    return list
  }

  const saidByDicts = new Set(
    dicts.flatMap((dict) =>
      NAMES_STRINGS.flatMap((operator) => (dict.get(operator) ?? []).map(({ value }) => value)),
    ),
  )
  const said = strings.items.map((item, index) =>
    saidByDicts.has(index + OWN_STRINGS) ? item : undefined,
  )
  const numberOf = (text: string): number => {
    const known = STANDARD_STRINGS.indexOf(text)
    if (known >= 0) return known
    const written = Buffer.from(text, 'latin1')
    const same = said.findIndex((item) => item?.equals(written))
    const free = same < 0 ? said.indexOf(undefined) : same
    const place = free < 0 ? said.length : free
    said[place] = written
    return place + OWN_STRINGS
  }
  const listed = listOf(0, (old) => {
    if (isCidKeyed) return kept.haveNewCids ? kept.glyphs.get(old)! : charset[old]!
    return old && numberOf(kept.nameOf(old))
  })
  while (said.length && said.at(-1) === undefined) said.pop()
  const stringsNow = writtenIndex(said.map((item) => item ?? Buffer.alloc(0)))

  const codes = [...(kept.glyphOfCode ?? encoding ?? [])]
    .flatMap(([code, glyph]) => {
      const now = kept.glyphs.get(glyph)
      return now ? [{ code, sid: listed[now]! }] : []
    })
    .sort((a, b) => a.code - b.code)
  const tablesNow: [operator: number, table: Buffer][] = [
    [OP.CharStrings, writtenIndex(listOf(NOTHING, (old) => outlines.items[old]!))],
    [OP.charset, Buffer.concat([Buffer.of(0), u16s(...listed.slice(1))])],
  ]
  if (privateOf)
    tablesNow.push([OP.FDSelect, Buffer.from([0, ...listOf(0, (old) => privateOf.entries[old]!)])])
  if (encoding)
    tablesNow.push([
      OP.Encoding,
      Buffer.concat([
        Buffer.of(0x80, 0, codes.length),
        ...codes.map(({ code, sid }) => Buffer.concat([Buffer.of(code), u16s(sid)])),
      ]),
    ])

  const font = Buffer.from(cff)
  const placeOfCharset = top.has(OP.charset)
    ? Buffer.alloc(0)
    : Buffer.of(LONG, 0, 0, 0, 0, OP.charset)
  const topsLength = writtenIndex([
    Buffer.alloc(topBytes.end - topBytes.start + placeOfCharset.length),
  ]).length
  const rest = without(tables, strings.end, cff.length)
  const startOfRest = topsAt + topsLength + stringsNow.length
  const placeNow = (place: number) => {
    const lengths = rest.map(({ start, end }) => Math.min(end, place) - start)
    return startOfRest + lengths.reduce((sum, length) => sum + Math.max(0, length), 0)
  }
  const set = (operand: { at: number } | undefined, value: number) => {
    if (!operand) return
    if (font[operand.at] !== LONG)
      throw new LeftoverError('The names in a font program cannot be taken out', [])
    font.writeInt32BE(value, operand.at + 1)
  }
  for (const dict of dicts) {
    for (const place of [dict.get(OP.FDArray)?.[0], dict.get(OP.Private)?.[1]])
      if (place?.value) set(place, placeNow(place.value))
  }
  let end = placeNow(cff.length)
  for (const [operator, table] of tablesNow) {
    if (operator === OP.charset && placeOfCharset.length) placeOfCharset.writeInt32BE(end, 1)
    else set(top.get(operator)?.[0], end)
    end += table.length
  }
  return Buffer.concat([
    font.subarray(0, topsAt),
    writtenIndex([Buffer.concat([font.subarray(topBytes.start, topBytes.end), placeOfCharset])]),
    stringsNow,
    ...rest.map(({ start, end }) => font.subarray(start, end)),
    ...tablesNow.map(([, table]) => table),
  ])
}
