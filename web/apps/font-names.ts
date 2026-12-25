const FAMILY = [1, 16]
const [UNICODE, WINDOWS] = [0, 3]

/** The names that a font file, or the font called `family` in a collection of fonts, gives its family. */
export function familyNamesIn(bytes: ArrayBuffer, family: string): string[] {
  const file = new DataView(bytes)
  const tagAt = (at: number) => String.fromCharCode(...new Uint8Array(bytes, at, 4))
  const fonts =
    tagAt(0) === 'ttcf'
      ? Array.from({ length: file.getUint32(8) }, (_, i) => namesAt(file.getUint32(12 + 4 * i)))
      : [namesAt(0)]
  return (fonts.length > 1 ? fonts.find((names) => names.includes(family)) : fonts[0]) ?? []

  function namesAt(font: number): string[] {
    const tables = Array.from({ length: file.getUint16(font + 4) }, (_, i) => font + 12 + 16 * i)
    const entry = tables.find((at) => tagAt(at) === 'name')
    if (entry === undefined) return []
    const start = file.getUint32(entry + 8)
    const strings = start + file.getUint16(start + 4)
    const names = new Set<string>()
    for (let i = 0; i < file.getUint16(start + 2); i++) {
      const record = start + 6 + 12 * i
      const [platform, , , name, length, offset] = [0, 2, 4, 6, 8, 10].map((at) =>
        file.getUint16(record + at),
      ) as [number, number, number, number, number, number]
      if (!FAMILY.includes(name) || (platform !== UNICODE && platform !== WINDOWS)) continue
      names.add(new TextDecoder('utf-16be').decode(new Uint8Array(bytes, strings + offset, length)))
    }
    return [...names]
  }
}
