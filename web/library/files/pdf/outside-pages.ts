import type { OpenPdf } from '../../pdf/open'
import { utf16, withRoom, type Pdfium } from '../../pdf/pdfium'
import type { PdfBookmark, PdfContent } from '../contract'
import { targetOf } from './targets'

const PROPERTIES = {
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
      bookmarks.push({
        place,
        title: utf16(pdfium, (start, bytes) =>
          pdfium.FPDFBookmark_GetTitle(bookmark, start, bytes),
        ),
        ...(target && { target }),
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
    const name = utf16(pdfium, (start, bytes) =>
      pdfium.FPDFAttachment_GetName(attachment, start, bytes),
    )
    const description = utf16(pdfium, (start, bytes) =>
      pdfium.EPDFAttachment_GetDescription(attachment, start, bytes),
    )
    const size = withRoom(pdfium, 4, (start) =>
      pdfium.FPDFAttachment_GetFile(attachment, 0, 0, start)
        ? pdfium.memory.HEAPU32[start >> 2]!
        : 0,
    )
    return { place: { attachment: name }, size, ...(description && { description }) }
  })
}

export function readProperties(pdfium: Pdfium, { document }: OpenPdf): PdfContent['properties'] {
  const read = Object.entries(PROPERTIES).map(([name, tag]) => [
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

export const readForms = (pdfium: Pdfium, { document }: OpenPdf) => ({
  hasTags: Boolean(pdfium.FPDFCatalog_IsTagged(document)),
  hasXfa: XFA.includes(pdfium.FPDF_GetFormType(document)),
})
