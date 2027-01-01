import type { OpenPdf } from '../../pdf/open'
import { utf16, withRoom, type Pdfium } from '../../pdf/pdfium'
import type { PdfBookmark, PdfContent } from '../contract'
import { attachedFile } from './attached-file'
import { targetOf } from './targets'

export const NAMES_OF_PROPERTIES = {
  title: 'Title',
  author: 'Author',
  subject: 'Subject',
  keywords: 'Keywords',
  creator: 'Creator',
  producer: 'Producer',
}
/** Table 22 of ISO 32000-1. */
const PERMISSIONS = { change: 1 << 3, annotate: 1 << 5, copy: 1 << 4, print: 1 << 2 }
/** The kinds of forms in fpdf_formfill.h that are XFA. */
const XFA = [2, 3]
/** The views in fpdf_doc.h that fit a width or a rectangle, and which of their numbers is the top. */
const TOP_IN_A_VIEW = new Map([
  [3, 0],
  [5, 3],
  [7, 0],
])

function topOf(pdfium: Pdfium, document: number, bookmark: number): number | undefined {
  const action = pdfium.FPDFBookmark_GetAction(bookmark)
  const destination = action
    ? pdfium.FPDFAction_GetDest(document, action)
    : pdfium.FPDFBookmark_GetDest(document, bookmark)
  if (!destination) return
  return withRoom(pdfium, 6 * 4, (start) => {
    const [hasX, hasY, hasZoom, x, y, zoom] = [0, 1, 2, 3, 4, 5].map((each) => start + each * 4)
    pdfium.memory.HEAP32[hasY! >> 2] = 0
    const isKnown = pdfium.FPDFDest_GetLocationInPage(
      destination,
      ...([hasX, hasY, hasZoom, x, y, zoom] as [number, number, number, number, number, number]),
    )
    const rounded = (at: number) => Math.round(pdfium.memory.HEAPF32[at >> 2]! * 1_000) / 1_000
    if (isKnown && pdfium.memory.HEAP32[hasY! >> 2]) return rounded(y!)
    const [count, numbers] = [start, start + 4]
    const place = TOP_IN_A_VIEW.get(pdfium.FPDFDest_GetView(destination, count, numbers))
    if (place === undefined || pdfium.memory.HEAP32[count >> 2]! <= place) return
    return rounded(numbers + place * 4)
  })
}

export function readBookmarks(pdfium: Pdfium, { document }: OpenPdf): PdfBookmark[] {
  const seen = new Set<number>()
  const under = (parent: number, way: readonly number[]): PdfBookmark[] => {
    const bookmarks: PdfBookmark[] = []
    let next = pdfium.FPDFBookmark_GetFirstChild(document, parent)
    while (next && !seen.has(next)) {
      const bookmark = next
      seen.add(bookmark)
      const place = { bookmark: [...way, bookmarks.length] }
      const target = targetOf(pdfium, document, {
        action: pdfium.FPDFBookmark_GetAction(bookmark),
        destination: pdfium.FPDFBookmark_GetDest(document, bookmark),
      })
      const top = topOf(pdfium, document, bookmark)
      bookmarks.push({
        place,
        title: utf16(pdfium, (start, bytes) =>
          pdfium.FPDFBookmark_GetTitle(bookmark, start, bytes),
        ),
        ...(target && { target }),
        ...(top !== undefined && { top }),
        children: under(bookmark, place.bookmark),
      })
      next = pdfium.FPDFBookmark_GetNextSibling(document, bookmark)
    }
    return bookmarks
  }
  return under(0, [])
}

export function readAttachments(pdfium: Pdfium, { document }: OpenPdf): PdfContent['attachments'] {
  const count = pdfium.FPDFDoc_GetAttachmentCount(document)
  return Array.from({ length: count }, (_, index) => {
    const attachment = pdfium.FPDFDoc_GetAttachment(document, index)
    const { name, size } = attachedFile(pdfium, attachment)
    const description = utf16(pdfium, (start, bytes) =>
      pdfium.EPDFAttachment_GetDescription(attachment, start, bytes),
    )
    return { place: { attachment: name }, size, ...(description && { description }) }
  })
}

export function readProperties(pdfium: Pdfium, { document }: OpenPdf): PdfContent['properties'] {
  const read = Object.entries(NAMES_OF_PROPERTIES).map(([name, tag]) => [
    name,
    utf16(pdfium, (start, bytes) => pdfium.FPDF_GetMetaText(document, tag, start, bytes)),
  ])
  return Object.fromEntries(read.filter(([, text]) => text))
}

export function readAllowed(pdfium: Pdfium, { document }: OpenPdf): PdfContent['allowed'] {
  const permitted = pdfium.FPDF_GetDocPermissions(document)
  const isAllowed = (permission: number) => Boolean(permitted & permission)
  return {
    change: isAllowed(PERMISSIONS.change),
    annotate: isAllowed(PERMISSIONS.annotate),
    copy: isAllowed(PERMISSIONS.copy),
    print: isAllowed(PERMISSIONS.print),
  }
}

export const readKinds = (pdfium: Pdfium, { document }: OpenPdf) => ({
  hasTags: Boolean(pdfium.FPDFCatalog_IsTagged(document)),
  hasXfa: XFA.includes(pdfium.FPDF_GetFormType(document)),
})
