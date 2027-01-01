import { withPage, type OpenPdf } from '../../pdf/open'
import { utf16, type Pdfium } from '../../pdf/pdfium'
import type { PdfContent, PdfPage, PdfRect, ReadRequest } from '../contract'
import { readAnnotations, readLinks } from './annotations'
import { fieldsOf, readFieldsOn, type Widget } from './fields'
import { finderOf } from './find'
import { linesOf, type Line } from './lines'
import {
  readAllowed,
  readAttachments,
  readBookmarks,
  readKinds,
  readProperties,
} from './outside-pages'
import { picturesOn } from './pictures-on-page'
import { rectFrom } from './rects'

type LookAtPage = (
  page: number,
  index: number,
  found: { lines: readonly Line[]; widgets: readonly Widget[]; pictures: readonly PdfRect[] },
) => void

/** GenOffice leaves the others out, as parts of a line or a shadow. */
const isLargeEnough = ([left, bottom, right, top]: PdfRect) =>
  right - left >= 3 && top - bottom >= 3

/** For some pages, the way in which they are turned while they are read: it decides what PDFium takes for a line. */
export type Turns = ReadonlyMap<number, PdfPage['rotation']>

export function turnFor(pdfium: Pdfium, page: number, rotation: PdfPage['rotation'] | undefined) {
  if (rotation !== undefined) pdfium.FPDFPage_SetRotation(page, rotation / 90)
}

function readPage(pdfium: Pdfium, pdf: OpenPdf, page: number, index: number, turns?: Turns) {
  const rotation = (pdfium.FPDFPage_GetRotation(page) * 90) as PdfPage['rotation']
  turnFor(pdfium, page, turns?.get(index))
  const lines = linesOf(pdfium, page, index)
  const pictures = picturesOn(pdfium, page).map(({ rect }) => rect)
  const label = utf16(pdfium, (start, bytes) =>
    pdfium.FPDF_GetPageLabel(pdf.document, index, start, bytes),
  )
  const content: PdfPage = {
    place: { page: index },
    box: rectFrom(pdfium, (start) => pdfium.FPDF_GetPageBoundingBox(page, start))!,
    rotation,
    ...(label && { label }),
    hasText: lines.length > 0,
    lines: lines.map(({ letters: _, continuesTheOneBefore: __, ...line }) => line),
    annotations: readAnnotations(pdfium, page, index),
    links: readLinks(pdfium, pdf.document, page, index),
    pictures: pictures.filter(isLargeEnough).map((rect) => ({ place: { page: index, rect } })),
  }
  return { content, lines, widgets: readFieldsOn(pdfium, pdf, page, index), pictures }
}

export function readContent(
  pdfium: Pdfium,
  pdf: OpenPdf,
  {
    signatures,
    find,
    look,
    turns,
  }: {
    signatures: PdfContent['signatures']
    find?: ReadRequest['find']
    look?: LookAtPage
    turns?: Turns
  },
): PdfContent {
  const findOn = find && finderOf(find)
  const pages = Array.from({ length: pdf.pages }, (_, index) =>
    withPage(pdfium, pdf, index, (page) => {
      const { content, ...found } = readPage(pdfium, pdf, page, index, turns)
      look?.(page, index, found)
      return { content, widgets: found.widgets, matches: findOn?.(found.lines) ?? [] }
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
    signatures,
    ...(find && { matches: pages.flatMap(({ matches }) => matches) }),
  }
}
