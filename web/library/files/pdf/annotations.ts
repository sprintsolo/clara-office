import { parsePdfDate } from '../../../../apps/pdf/src/renderer/note-threads'
import { annotationsOn } from '../../pdf/annotations'
import { utf16, withRoom, type Pdfium } from '../../pdf/pdfium'
import type { PdfAnnotation, PdfPage } from '../contract'
import { attachedFile } from './attached-file'
import { rectFrom } from './rects'
import { targetOf } from './targets'

const FILE_ATTACHMENT = 'fileattachment'
/** By their numbers in fpdf_annot.h. */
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
  [17, FILE_ATTACHMENT],
  [18, 'sound'],
  [19, 'movie'],
  [21, 'screen'],
  [24, 'watermark'],
  [25, '3d'],
  [26, 'richmedia'],
  [28, 'redact'],
])
/** The kinds that GenOffice's edits take. */
const EDITED = new Set(
  'note line square circle polygon highlight underline squiggly strikeout stamp caret ink'.split(
    ' ',
  ),
)
const HIDDEN = 1 << 1
/** The annotation that this one answers, or that it is grouped with. */
const IN_REPLY_TO = 'IRT'
const REPLY = 1

function answered(pdfium: Pdfium, page: number, annotation: number): number | undefined {
  if (pdfium.EPDFAnnot_GetReplyType(annotation) !== REPLY) return
  const parent = pdfium.FPDFAnnot_GetLinkedAnnot(annotation, IN_REPLY_TO)
  if (!parent) return
  const index = pdfium.FPDFPage_GetAnnotIndex(page, parent)
  pdfium.FPDFPage_CloseAnnot(parent)
  return index < 0 ? undefined : index
}

function cornersOf(pdfium: Pdfium, annotation: number): number[] {
  const EIGHT_NUMBERS = 8 * 4
  return withRoom(pdfium, EIGHT_NUMBERS, (start) =>
    Array.from({ length: pdfium.FPDFAnnot_CountAttachmentPoints(annotation) }, (_, index) => {
      pdfium.FPDFAnnot_GetAttachmentPoints(annotation, index, start)
      return [...pdfium.memory.HEAPF32.slice(start >> 2, (start + EIGHT_NUMBERS) >> 2)]
    }).flat(),
  )
}

export function readAnnotations(pdfium: Pdfium, page: number, pageIndex: number): PdfAnnotation[] {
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
      const attachment = kind === FILE_ATTACHMENT && pdfium.FPDFAnnot_GetFileAttachment(annotation)
      const objNum = EDITED.has(kind) && pdfium.EPDFAnnot_GetObjectNumber(annotation)
      const quadPoints = objNum ? cornersOf(pdfium, annotation) : []
      const annot = objNum && {
        pageIndex,
        objNum,
        type: kind,
        rect,
        ...(quadPoints.length && { quadPoints }),
        contents: text,
      }
      const read: PdfAnnotation = {
        place: { page: pageIndex, rect },
        kind,
        ...(text && { text }),
        ...(author && { author }),
        ...(time !== null && { date: new Date(time).toISOString() }),
        ...(attachment && { file: attachedFile(pdfium, attachment) }),
        ...(annot && { annot }),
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
  pageIndex: number,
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
      if (rect && target) links.push({ place: { page: pageIndex, rect }, target })
    }
    return links
  })
}
