export type Letter = {
  name: string
  code: number
  unicode: number
  width: number
  box: readonly [left: number, bottom: number, width: number, height: number]
  /** The glyphs that a TrueType font puts together instead of drawing the box. */
  parts?: readonly number[]
}

export const TAGGED = 'AAAAAA+Letters'

const u8 = (...values: number[]) => Buffer.from(values)
const u16 = (...values: number[]) => {
  const bytes = Buffer.alloc(2 * values.length)
  values.forEach((value, index) => bytes.writeUInt16BE(value & 0xffff, 2 * index))
  return bytes
}
const u32 = (...values: number[]) => {
  const bytes = Buffer.alloc(4 * values.length)
  values.forEach((value, index) => bytes.writeUInt32BE(value, 4 * index))
  return bytes
}

const endsOf = (parts: readonly Buffer[], start = 0) => {
  let end = start
  return [start, ...parts.map((part) => (end += part.length))]
}

/** Adobe Type 1 Font Format, chapter 7. */
function coded(plain: Buffer, key: number): Buffer {
  return Buffer.from(
    Buffer.concat([Buffer.alloc(4), plain]).map((byte) => {
      const cipher = byte ^ (key >> 8)
      key = ((cipher + key) * 52845 + 22719) & 0xffff
      return cipher
    }),
  )
}
const [KEY_OF_PROGRAM, KEY_OF_GLYPH] = [55665, 4330]

export function decodedType1(program: Buffer): string {
  const start = program.indexOf('eexec\n') + 'eexec\n'.length
  let key = KEY_OF_PROGRAM
  const plain = program.subarray(start).map((cipher) => {
    const byte = cipher ^ (key >> 8)
    key = ((cipher + key) * 52845 + 22719) & 0xffff
    return byte
  })
  return Buffer.from(plain).toString('latin1')
}

export function type1Of(letters: readonly Letter[]): Buffer {
  const number = (value: number) => Buffer.concat([u8(255), u32(value >>> 0)])
  const outlines = [
    { name: '.notdef', code: [number(0), number(500), u8(13, 14)] },
    ...letters.map(({ name, width, box: [x, y, w, h] }) => ({
      name,
      code: [
        ...[number(0), number(width), u8(13), number(x), number(y), u8(21), number(w), u8(6)],
        ...[number(h), u8(7), number(-w), u8(6, 9, 14)],
      ],
    })),
  ].map(({ name, code }) => {
    const bytes = coded(Buffer.concat(code), KEY_OF_GLYPH)
    return Buffer.concat([Buffer.from(`/${name} ${bytes.length} RD `), bytes, Buffer.from(' ND\n')])
  })
  const clear = `%!PS-AdobeFont-1.0: ${TAGGED}
11 dict begin
/FontName /${TAGGED} def
/PaintType 0 def
/FontType 1 def
/FontMatrix [0.001 0 0 0.001 0 0] readonly def
/Encoding 256 array 0 1 255 {1 index exch /.notdef put} for
${letters.map(({ code, name }) => `dup ${code} /${name} put\n`).join('')}readonly def
/FontBBox {0 0 1000 1000} readonly def
currentdict end
currentfile eexec
`
  const program = Buffer.concat([
    Buffer.from(`dup /Private 8 dict dup begin
/RD {string currentfile exch readstring pop} executeonly def
/ND {noaccess def} executeonly def
/BlueValues [] def
/password 5839 def
2 index /CharStrings ${outlines.length} dict dup begin
`),
    ...outlines,
    Buffer.from('end end readonly put noaccess put dup /FontName get exch definefont pop\n'),
    Buffer.from('mark currentfile closefile\n'),
  ])
  return Buffer.concat([
    Buffer.from(clear),
    coded(program, KEY_OF_PROGRAM),
    Buffer.from(`\n${`${'0'.repeat(64)}\n`.repeat(8)}cleartomark\n`),
  ])
}

export const FIRST_OWN_STRING = 391

/** Adobe Technical Note 5176. */
export function cffOf(letters: readonly Letter[]): Buffer {
  const index = (items: readonly Buffer[]) =>
    items.length
      ? Buffer.concat([u16(items.length), u8(4), u32(...endsOf(items, 1)), ...items])
      : u16(0)
  const number = (value: number) => Buffer.concat([u8(28), u16(value)])
  const place = (value: number) => Buffer.concat([u8(29), u32(value)])
  const outlines = index([
    u8(14),
    ...letters.map(({ width, box: [x, y, w, h] }) =>
      Buffer.concat([
        ...[number(width), number(x), number(y), u8(21), number(w), u8(6)],
        ...[number(h), u8(7), number(-w), u8(6, 14)],
      ]),
    ),
  ])
  const charset = Buffer.concat([u8(0), u16(...letters.map((_, at) => FIRST_OWN_STRING + at))])
  const encoding = u8(0, letters.length, ...letters.map(({ code }) => code))
  const names = index(letters.map(({ name }) => Buffer.from(name)))
  const head = Buffer.concat([u8(1, 0, 4, 4), index([Buffer.from(TAGGED)])])
  const top = (start: number) => {
    const [charsetAt, encodingAt, outlinesAt, privateAt] = endsOf(
      [charset, encoding, outlines],
      start,
    ) as [number, number, number, number]
    return index([
      Buffer.concat([
        ...[place(charsetAt), u8(15), place(encodingAt), u8(16), place(outlinesAt), u8(17)],
        ...[place(0), place(privateAt), u8(18)],
      ]),
    ])
  }
  const start = head.length + top(0).length + names.length + index([]).length
  return Buffer.concat([head, top(start), names, index([]), charset, encoding, outlines])
}

/** iText writes nothing at all for the letters that are left out. */
export function cffByNumberOf(letters: readonly Letter[]): Buffer {
  const index = (...items: Buffer[]) =>
    Buffer.concat([u16(items.length), u8(4), u32(...endsOf(items, 1)), ...items])
  const number = (value: number) => Buffer.concat([u8(28), u16(value)])
  const place = (value: number) => Buffer.concat([u8(29), u32(value)])
  const outlines = index(
    u8(),
    ...letters.map(({ width, box: [x, y, w, h] }) =>
      Buffer.concat([
        ...[number(width), number(x), number(y), u8(21), number(w), u8(6)],
        ...[number(h), u8(7), number(-w), u8(6, 14)],
      ]),
    ),
  )
  const charset = Buffer.concat([u8(0), u16(...letters.map((_, at) => at + 1))])
  const select = u8(0, 0, ...letters.map(() => 1))
  const names = index(Buffer.from('Adobe'), Buffer.from('Identity'))
  const head = Buffer.concat([u8(1, 0, 4, 4), index(Buffer.from(TAGGED))])
  const restFrom = (start: number) => {
    const [charsetAt, selectAt, outlinesAt, dictsAt] = endsOf([charset, select, outlines], start)
    const dictsOf = (privateAt: number) =>
      index(u8(), Buffer.concat([place(0), place(privateAt), u8(18)]))
    const top = Buffer.concat([
      ...[number(FIRST_OWN_STRING), number(FIRST_OWN_STRING + 1), number(0), u8(12, 30)],
      ...[place(charsetAt!), u8(15), place(outlinesAt!), u8(17)],
      ...[place(dictsAt!), u8(12, 36), place(selectAt!), u8(12, 37)],
    ])
    const dicts = dictsOf(dictsAt! + dictsOf(0).length)
    return { top: index(top), rest: [charset, select, outlines, dicts] }
  }
  const start = head.length + restFrom(0).top.length + names.length + 2
  const { top, rest } = restFrom(start)
  return Buffer.concat([head, top, names, u16(0), ...rest])
}

const [ARE_PLACES, MORE_FOLLOW] = [2, 0x20]
const partOf = (glyph: number, index: number, all: readonly number[]) =>
  u16(ARE_PLACES | (index < all.length - 1 ? MORE_FOLLOW : 0), glyph, 0)

type Box = Letter['box']
const NOTHING: Box = [0, 0, 0, 0]
export function trueTypeOf(letters: readonly Letter[], unknown = NOTHING): Buffer {
  const count = letters.length + 1
  const outlineOf = ([x, y, w, h]: Box, parts?: readonly number[]) => {
    const size = [x, y, x + w, y + h]
    if (parts) return Buffer.concat([u16(-1, ...size), ...parts.map(partOf)])
    if (!w && !h) return Buffer.alloc(0)
    return Buffer.concat([
      u16(1, ...size, 3, 0),
      u8(1, 1, 1, 1),
      ...[u16(x, 0, w, 0), u16(y, h, 0, -h)],
    ])
  }
  const outlines = [outlineOf(unknown), ...letters.map(({ box, parts }) => outlineOf(box, parts))]
  const ofMacintosh = Buffer.alloc(256)
  letters.forEach(({ code }, at) => (ofMacintosh[code] = at + 1))
  const byUnicode = letters
    .map(({ unicode }, at) => ({ unicode, glyph: at + 1 }))
    .sort((a, b) => a.unicode - b.unicode)
  const segments = [...byUnicode, { unicode: 0xffff, glyph: 0x10000 }]
  const [ends, steps] = [
    segments.map(({ unicode }) => unicode),
    segments.map(({ unicode, glyph }) => glyph - unicode),
  ]
  const size = 16 + 8 * segments.length
  const ofWindows = [
    u16(4, size, 0, 2 * segments.length, 0, 0, 0, ...ends, 0, ...ends, ...steps),
    u16(...segments.map(() => 0)),
  ]
  const tables: [string, Buffer][] = [
    [
      'cmap',
      Buffer.concat([
        ...[u16(0, 2, 1, 0), u32(20), u16(3, 1), u32(20 + 6 + 256)],
        ...[u16(0, 262, 0), ofMacintosh, ...ofWindows],
      ]),
    ],
    ['glyf', Buffer.concat(outlines)],
    [
      'head',
      Buffer.concat([
        ...[u32(0x00010000, 0x00010000, 0, 0x5f0f3cf5), u16(0, 1000), Buffer.alloc(16)],
        u16(0, 0, 1000, 1000, 0, 8, 2, 1, 0),
      ]),
    ],
    ['hhea', Buffer.concat([u32(0x00010000), u16(1000, 0, 0, 1000), Buffer.alloc(22), u16(count)])],
    ['hmtx', u16(500, 0, ...letters.flatMap(({ width, box: [x] }) => [width, x]))],
    ['loca', u32(...endsOf(outlines))],
    ['maxp', Buffer.concat([u32(0x00010000), u16(count, 4, 1, 0, 0, 2), Buffer.alloc(16)])],
    ['name', Buffer.concat([u16(0, 1, 18, 1, 0, 0, 6, TAGGED.length, 0), Buffer.from(TAGGED)])],
    [
      'post',
      Buffer.concat([
        ...[u32(0x00020000), Buffer.alloc(28), u16(count, 0, ...letters.map((_, at) => 258 + at))],
        ...letters.map(({ name }) => Buffer.concat([u8(name.length), Buffer.from(name)])),
      ]),
    ],
  ]
  const bodies = tables.map(([, table]) => Buffer.concat([table, Buffer.alloc(-table.length & 3)]))
  const starts = endsOf(bodies, 12 + 16 * tables.length)
  return Buffer.concat([
    ...[u32(0x00010000), u16(tables.length, 128, 3, 0)],
    ...tables.flatMap(([tag, table], at) => [Buffer.from(tag), u32(0, starts[at]!, table.length)]),
    ...bodies,
  ])
}
