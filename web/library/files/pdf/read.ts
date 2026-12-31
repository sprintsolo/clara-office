import { withPage, type OpenPdf } from '../../pdf/open'
import { utf16, type Pdfium } from '../../pdf/pdfium'
import type { PdfContent, PdfPage, ReadRequest } from '../contract'
import { readAnnotations, readLinks } from './annotations'
import { fieldsOf, readFieldsOn } from './fields'
import { finderOf } from './find'
import { linesOf, type Line } from './lines'
import {
  readAllowed,
  readAttachments,
  readBookmarks,
  readKinds,
  readProperties,
} from './outside-pages'
import { rectFrom } from './rects'

export type LookAtPage = (page: number, index: number, lines: readonly Line[]) => void

function readPage(pdfium: Pdfium, pdf: OpenPdf, page: number, index: number) {
  const lines = linesOf(pdfium, page, index)
  const label = utf16(pdfium, (start, bytes) =>
    pdfium.FPDF_GetPageLabel(pdf.document, index, start, bytes),
  )
  const content: PdfPage = {
    place: { page: index },
    box: rectFrom(pdfium, (start) => pdfium.FPDF_GetPageBoundingBox(page, start))!,
    rotation: (pdfium.FPDFPage_GetRotation(page) * 90) as PdfPage['rotation'],
    ...(label && { label }),
    hasText: lines.length > 0,
    lines: lines.map(({ letters: _, continuesTheOneBefore: __, ...line }) => line),
    annotations: readAnnotations(pdfium, page, index),
    links: readLinks(pdfium, pdf.document, page, index),
  }
  return { content, lines, widgets: readFieldsOn(pdfium, pdf, page, index) }
}

export function readContent(
  pdfium: Pdfium,
  pdf: OpenPdf,
  { find, look }: { find?: ReadRequest['find']; look?: LookAtPage } = {},
): PdfContent {
  const findOn = find && finderOf(find)
  const pages = Array.from({ length: pdf.pages }, (_, index) =>
    withPage(pdfium, pdf, index, (page) => {
      const { content, lines, widgets } = readPage(pdfium, pdf, page, index)
      look?.(page, index, lines)
      return { content, widgets, matches: findOn?.(lines) ?? [] }
    }),
  )
  return {
    pages: pages.map(({ content }) => content),
    fields: fieldsOf(pages.flatMap(({ widgets }) => widgets)),
    bookmarks: readBookmarks(pdfium, pdf),
    attachments: readAttachments(pdfium, pdf),
    properties: readProperties(pdfium, pdf),
    allowed: readAllowed(pdfium, pdf),
    ...readKinds(pdfium, pdf),
    ...(find && { matches: pages.flatMap(({ matches }) => matches) }),
  }
}
