const [WINDOWS, UNICODE, ENGLISH, FAMILY] = [3, 1, 0x409, 1]

/** A font file with nothing but names. More than one font makes it a collection. */
export function fontFile(fonts: string[][]): ArrayBuffer {
  const isCollection = fonts.length > 1
  const parts: Buffer[] = []
  let at = isCollection ? 12 + 4 * fonts.length : 0
  const offsets = fonts.map((names) => {
    const start = at
    const strings = names.map((name) => Buffer.from(name, 'utf16le').swap16())
    const directory = Buffer.alloc(28)
    directory.writeUInt32BE(0x00010000, 0)
    directory.writeUInt16BE(1, 4)
    directory.write('name', 12)
    directory.writeUInt32BE(start + directory.length, 20)
    const table = Buffer.alloc(6 + 12 * names.length)
    table.writeUInt16BE(names.length, 2)
    table.writeUInt16BE(table.length, 4)
    let offset = 0
    strings.forEach((text, i) => {
      const record = [WINDOWS, UNICODE, ENGLISH, FAMILY, text.length, offset]
      record.forEach((value, k) => table.writeUInt16BE(value, 6 + 12 * i + 2 * k))
      offset += text.length
    })
    parts.push(directory, table, ...strings)
    at += directory.length + table.length + offset
    return start
  })
  if (isCollection) {
    const header = Buffer.alloc(12 + 4 * fonts.length)
    header.write('ttcf')
    header.writeUInt32BE(0x00010000, 4)
    header.writeUInt32BE(fonts.length, 8)
    offsets.forEach((offset, i) => header.writeUInt32BE(offset, 12 + 4 * i))
    parts.unshift(header)
  }
  return new Uint8Array(Buffer.concat(parts)).buffer
}
