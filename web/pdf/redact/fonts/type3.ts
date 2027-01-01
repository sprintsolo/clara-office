import { PDFDict, PDFRef, PDFStream, type PDFDocument, type PDFName, type PDFObject } from 'pdf-lib'
import { dictAt, name } from '../../compose/objects'
import { unpacked, usedOnly } from '../content'
import { nameOfCodes } from './names-of-codes'
import type { Glyphs, NewOrder } from './order'

type Drawing = { key: PDFName; called: string; object: PDFObject }
const drawingsOf = (font: PDFDict): Drawing[] =>
  (dictAt(font, 'CharProcs')?.entries() ?? [])
    .map(([key, object]) => ({ key, called: key.decodeText(), object }))
    .sort((a, b) => numberOf(a.object) - numberOf(b.object))
const numberOf = (object: PDFObject) => (object instanceof PDFRef ? object.objectNumber : 0)

const contentIn = ({ context }: PDFDict, object: PDFObject | undefined): Uint8Array => {
  const stream = context.lookup(object)
  return stream instanceof PDFStream ? unpacked(stream) : new Uint8Array()
}

export function type3In(font: PDFDict): Glyphs {
  const drawings = [undefined, ...drawingsOf(font)]
  const glyphOf = new Map(drawings.map((drawing, glyph) => [drawing?.called, glyph]))
  const nameOf = nameOfCodes(font)
  return {
    count: drawings.length,
    isCidKeyed: false,
    glyphsOf: () => (code) => [glyphOf.get(nameOf(code)) ?? 0],
    outlineOf: (glyph) => contentIn(font, drawings[glyph]?.object),
    nameOf: (glyph) => drawings[glyph]?.called,
  }
}

export function emptyType3(
  document: PDFDocument,
  font: PDFDict,
  codes: Iterable<number>,
  order?: NewOrder,
): void {
  const { context } = document
  const drawn = new Set(Array.from(codes, nameOfCodes(font)))
  const all = drawingsOf(font)
  const inOrder = order ? order.glyphs.map((glyph) => all[glyph - 1]!) : all
  const kept = inOrder.filter(({ called }) => drawn.has(called))
  const glyphs = context.obj({}) as PDFDict
  for (const { key, called, object } of kept) {
    const stream = context.lookup(object)
    if (order && stream)
      glyphs.set(name(order.nameNow(called)), context.register(stream.clone(context)))
    else glyphs.set(key, object)
  }
  const contents = kept.map(({ object }) => contentIn(font, object))
  font.set(name('CharProcs'), glyphs)
  const resources = dictAt(font, 'Resources')
  if (resources) font.set(name('Resources'), usedOnly(document, resources, contents))
}
