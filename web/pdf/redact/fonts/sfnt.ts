export type Tables = Map<string, Buffer>

const [TRUE_TYPE, TRUE_TYPE_OF_APPLE, OPEN_TYPE] = [0x00010000, 0x74727565, 0x4f54544f]
const WHOLE_FONT_SUM = 0xb1b0afba

export const u16 = (bytes: Buffer, at: number): number =>
  (bytes[at] ?? 0) * 256 + (bytes[at + 1] ?? 0)
export const u32 = (bytes: Buffer, at: number): number =>
  u16(bytes, at) * 65536 + u16(bytes, at + 2)
export const u16s = (...values: readonly number[]): Buffer => {
  const bytes = Buffer.alloc(values.length * 2)
  values.forEach((value, index) => bytes.writeUInt16BE(value & 0xffff, index * 2))
  return bytes
}
export const u32s = (...values: readonly number[]): Buffer => {
  const bytes = Buffer.alloc(values.length * 4)
  values.forEach((value, index) => bytes.writeUInt32BE(value >>> 0, index * 4))
  return bytes
}

export function tablesOf(font: Buffer): Tables | undefined {
  if (![TRUE_TYPE, TRUE_TYPE_OF_APPLE, OPEN_TYPE].includes(u32(font, 0))) return undefined
  return new Map(
    Array.from({ length: u16(font, 4) }, (_, index): [string, Buffer] => {
      const record = 12 + 16 * index
      const start = u32(font, record + 8)
      const table = font.subarray(start, start + u32(font, record + 12))
      return [font.toString('latin1', record, record + 4), table]
    }),
  )
}

function sumOf(bytes: Buffer): number {
  let sum = 0
  for (let at = 0; at < bytes.length; at += 4) sum = (sum + u32(bytes, at)) >>> 0
  return sum
}

export function fontOf(tables: Tables): Buffer {
  const all = [...tables].sort(([a], [b]) => (a < b ? -1 : 1))
  const power = Math.floor(Math.log2(all.length))
  const range = 16 * 2 ** power
  const parts = [
    u32s(tables.has('CFF ') ? OPEN_TYPE : TRUE_TYPE),
    u16s(all.length, range, power, 16 * all.length - range),
  ]
  let end = 12 + 16 * all.length
  let head: { bytes: Buffer; at: number } | undefined
  const bodies = all.map(([tag, table]) => {
    const body = Buffer.alloc(Math.ceil(table.length / 4) * 4)
    table.copy(body)
    if (tag === 'head') {
      body.writeUInt32BE(0, 8)
      head = { bytes: body, at: end }
    }
    parts.push(Buffer.from(tag, 'latin1'), u32s(sumOf(body), end, table.length))
    end += body.length
    return body
  })
  const font = Buffer.concat([...parts, ...bodies])
  if (head) font.writeUInt32BE((WHOLE_FONT_SUM - sumOf(font)) >>> 0, head.at + 8)
  return font
}

export function tablesAround(cff: Buffer, glyphs: number): Tables {
  const head = Buffer.concat([u32s(0x00010000, 0, 0, 0x5f0f3cf5), u16s(0, 1000), Buffer.alloc(34)])
  const hhea = Buffer.concat([u32s(0x00010000), Buffer.alloc(30), u16s(1)])
  return new Map([
    ['CFF ', cff],
    ['head', head],
    ['hhea', hhea],
    ['hmtx', Buffer.alloc(4 + 2 * (glyphs - 1))],
    ['maxp', Buffer.concat([u32s(0x00005000), u16s(glyphs)])],
  ])
}
