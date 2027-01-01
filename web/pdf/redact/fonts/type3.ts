import { PDFDict, PDFStream, type PDFDocument } from 'pdf-lib'
import { dictAt, name } from '../../compose/objects'
import { unpacked, usedOnly } from '../content'
import { nameOfCodes } from './names-of-codes'

export function emptyType3(document: PDFDocument, font: PDFDict, codes: ReadonlySet<number>): void {
  const { context } = document
  const drawn = new Set(Array.from(codes, nameOfCodes(font)))
  const glyphs = context.obj({}) as PDFDict
  for (const [key, glyph] of dictAt(font, 'CharProcs')?.entries() ?? [])
    if (drawn.has(key.decodeText())) glyphs.set(key, glyph)
  font.set(name('CharProcs'), glyphs)

  const resources = dictAt(font, 'Resources')
  if (!resources) return
  const contents = glyphs.values().map((glyph) => {
    const stream = context.lookup(glyph)
    return stream instanceof PDFStream ? unpacked(stream) : new Uint8Array()
  })
  font.set(name('Resources'), usedOnly(document, resources, contents))
}
