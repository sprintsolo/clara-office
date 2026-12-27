const FAMILY = [1, 16]
const [UNICODE, WINDOWS] = [0, 3]

function tagIn(view: DataView, at: number): string {
  return String.fromCharCode(
    view.getUint8(at),
    view.getUint8(at + 1),
    view.getUint8(at + 2),
    view.getUint8(at + 3),
  )
}

function namesFromTable(table: DataView, start = 0): string[] {
  if (start + 6 > table.byteLength) return []
  const count = table.getUint16(start + 2)
  const strings = start + table.getUint16(start + 4)
  if (start + 6 + 12 * count > table.byteLength) return []
  const decoder = new TextDecoder('utf-16be')
  const names = new Set<string>()
  for (let i = 0; i < count; i++) {
    const record = start + 6 + 12 * i
    const [platform, , , name, length, offset] = [0, 2, 4, 6, 8, 10].map((at) =>
      table.getUint16(record + at),
    ) as [number, number, number, number, number, number]
    if (!FAMILY.includes(name) || (platform !== UNICODE && platform !== WINDOWS)) continue
    if (strings + offset + length > table.byteLength) continue
    names.add(
      decoder.decode(new Uint8Array(table.buffer, table.byteOffset + strings + offset, length)),
    )
  }
  return [...names]
}

export function familyNamesIn(bytes: ArrayBuffer, familyInCollection: string): string[] {
  const file = new DataView(bytes)
  if (bytes.byteLength < 12) return []
  if (tagIn(file, 0) !== 'ttcf') return namesAt(0)
  const fonts = file.getUint32(8)
  if (12 + 4 * fonts > bytes.byteLength) return []
  for (let i = 0; i < fonts; i++) {
    const names = namesAt(file.getUint32(12 + 4 * i))
    if (names.includes(familyInCollection)) return names
  }
  return []

  function namesAt(font: number): string[] {
    if (font + 12 > bytes.byteLength) return []
    const tables = Array.from({ length: file.getUint16(font + 4) }, (_, i) => font + 12 + 16 * i)
    const entry = tables.find((at) => at + 16 <= bytes.byteLength && tagIn(file, at) === 'name')
    if (entry === undefined) return []
    return namesFromTable(file, file.getUint32(entry + 8))
  }
}

async function viewAt(blob: Blob, start: number, length: number): Promise<DataView | null> {
  if (start < 0 || length < 0 || start + length > blob.size) return null
  return new DataView(await blob.slice(start, start + length).arrayBuffer())
}

export async function familyNamesInBlob(blob: Blob, familyInCollection: string): Promise<string[]> {
  const header = await viewAt(blob, 0, 12)
  if (!header) return []
  if (tagIn(header, 0) !== 'ttcf') return namesAt(0, header)
  const fonts = header.getUint32(8)
  const offsets = await viewAt(blob, 12, 4 * fonts)
  if (!offsets) return []
  for (let i = 0; i < fonts; i++) {
    const names = await namesAt(offsets.getUint32(4 * i))
    if (names.includes(familyInCollection)) return names
  }
  return []

  async function namesAt(font: number, sfntHeader?: DataView): Promise<string[]> {
    const sfnt = sfntHeader ?? (await viewAt(blob, font, 12))
    if (!sfnt) return []
    const tableCount = sfnt.getUint16(4)
    const directory = await viewAt(blob, font + 12, 16 * tableCount)
    if (!directory) return []
    let entry: number | undefined
    for (let i = 0; i < tableCount; i++) {
      if (tagIn(directory, 16 * i) === 'name') {
        entry = 16 * i
        break
      }
    }
    if (entry === undefined) return []
    const start = directory.getUint32(entry + 8)
    const declaredLength = directory.getUint32(entry + 12)
    if (declaredLength > 0) {
      const table = await viewAt(blob, start, declaredLength)
      if (table) return namesFromTable(table)
    }
    const nameHeader = await viewAt(blob, start, 6)
    if (!nameHeader) return []
    const count = nameHeader.getUint16(2)
    const stringOffset = nameHeader.getUint16(4)
    const records = await viewAt(blob, start, 6 + 12 * count)
    if (!records) return []
    let end = 6 + 12 * count
    for (let i = 0; i < count; i++) {
      const record = 6 + 12 * i
      const platform = records.getUint16(record)
      const name = records.getUint16(record + 6)
      if (!FAMILY.includes(name) || (platform !== UNICODE && platform !== WINDOWS)) continue
      end = Math.max(
        end,
        stringOffset + records.getUint16(record + 10) + records.getUint16(record + 8),
      )
    }
    const table = await viewAt(blob, start, Math.min(end, blob.size - start))
    return table ? namesFromTable(table) : []
  }
}
