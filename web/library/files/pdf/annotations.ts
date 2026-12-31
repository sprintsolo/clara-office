import { parsePdfDate } from '../../../../apps/pdf/src/renderer/note-threads'
import { utf16, withRoom, type Pdfium } from '../../pdf/pdfium'
import type { PdfAnnotation, PdfPage } from '../contract'
import { rectFrom } from './rects'
import { targetOf } from './targets'

/** By their numbers in fpdf_annot.h. What is not here is read elsewhere, or is no annotation of a person. */
const KINDS = new Map([
  [1, 'note'],
  [3, 'freetext'],
  [4, 'line'],
  [5, 'square'],
  [6, 'circle'],
  [7, 'polygon'],
  [8, 'polyline'],
  [9, 'highlight'],
  [10, 'underline'],
  [11, 'squiggly'],
  [12, 'strikeout'],
  [13, 'stamp'],
  [14, 'caret'],
  [15, 'ink'],
  [17, 'fileattachment'],
  [18, 'sound'],
  [19, 'movie'],
  [21, 'screen'],
  [24, 'watermark'],
  [25, '3d'],
  [26, 'richmedia'],
  [28, 'redact'],
])
const HIDDEN = 1 << 1
/** The annotation that this one answers, or that it is grouped with. */
const IN_REPLY_TO = 'IRT'
const REPLY = 1

export function* annotationsOn<T>(
  pdfium: Pdfium,
  page: number,
  read: (annotation: number, index: number) => T,
): Generator<T> {
  const count = pdfium.FPDFPage_GetAnnotCount(page)
  for (let index = 0; index < count; index++) {
    const annotation = pdfium.FPDFPage_GetAnnot(page, index)
    if (!annotation) continue
    try {
      yield read(annotation, index)
    } finally {
      pdfium.FPDFPage_CloseAnnot(annotation)
    }
  }
}

function answered(pdfium: Pdfium, page: number, annotation: number): number | undefined {
  if (pdfium.EPDFAnnot_GetReplyType(annotation) !== REPLY) return
  const parent = pdfium.FPDFAnnot_GetLinkedAnnot(annotation, IN_REPLY_TO)
  if (!parent) return
  const index = pdfium.FPDFPage_GetAnnotIndex(page, parent)
  pdfium.FPDFPage_CloseAnnot(parent)
  return index < 0 ? undefined : index
}

export function readAnnotations(pdfium: Pdfium, page: number, number: number): PdfAnnotation[] {
  const indexes = new Map<number, number>()
  const all = [
    ...annotationsOn(pdfium, page, (annotation, index) => {
      const kind = KINDS.get(pdfium.FPDFAnnot_GetSubtype(annotation))
      const isHidden = pdfium.FPDFAnnot_GetFlags(annotation) & HIDDEN
      const rect = rectFrom(pdfium, (start) => pdfium.FPDFAnnot_GetRect(annotation, start))
      if (!kind || isHidden || !rect) return
      indexes.set(index, indexes.size)
      const field = (key: string) =>
        utf16(pdfium, (start, bytes) =>
          pdfium.FPDFAnnot_GetStringValue(annotation, key, start, bytes),
        )
      const [text, author] = [field('Contents'), field('T')]
      const time = parsePdfDate(field('CreationDate')) ?? parsePdfDate(field('M'))
      const parent = answered(pdfium, page, annotation)
      const read: PdfAnnotation = {
        place: { page: number, rect },
        kind,
        ...(text && { text }),
        ...(author && { author }),
        ...(time !== null && { date: new Date(time).toISOString() }),
      }
      return { read, parent }
    }),
  ]
  return all.flatMap((each) => {
    if (!each) return []
    const answerTo = each.parent === undefined ? undefined : indexes.get(each.parent)
    return answerTo === undefined ? each.read : { ...each.read, answerTo }
  })
}

export function readLinks(
  pdfium: Pdfium,
  document: number,
  page: number,
  number: number,
): PdfPage['links'] {
  return withRoom(pdfium, 2 * 4, (position) => {
    const { memory } = pdfium
    const found = position + 4
    const links: PdfPage['links'][number][] = []
    memory.HEAP32[position >> 2] = 0
    while (pdfium.FPDFLink_Enumerate(page, position, found)) {
      const link = memory.HEAP32[found >> 2]!
      const rect = rectFrom(pdfium, (start) => pdfium.FPDFLink_GetAnnotRect(link, start))
      const target = targetOf(pdfium, document, {
        action: pdfium.FPDFLink_GetAction(link),
        destination: pdfium.FPDFLink_GetDest(document, link),
      })
      if (rect && target) links.push({ place: { page: number, rect }, target })
    }
    return links
  })
}
