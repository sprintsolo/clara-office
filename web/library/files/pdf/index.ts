import { OP_DOCS } from '../../../../apps/pdf/src/shared/op-docs'
import { withPage, withPdf, type OpenPdf } from '../../pdf/open'
import { utf16, withPdfium, type Pdfium } from '../../pdf/pdfium'
import { refusalOf } from '../../pdf/refusal'
import type {
  PdfContent,
  PdfPage,
  ReadAnswer,
  ReadRequest,
  Supported,
  Unsupported,
} from '../contract'
import { readAnnotations, readLinks } from './annotations'
import { fieldsOf, readFieldsOn } from './fields'
import { finderOf } from './find'
import { linesOf } from './lines'
import {
  readAllowed,
  readAttachments,
  readBookmarks,
  readKinds,
  readProperties,
} from './outside-pages'
import { rectFrom } from './rects'

const NOT_EDITED = 'This version reads a PDF and does not edit it.'

export const pdfEdits = (): Supported[] =>
  Object.keys(OP_DOCS).map((op) => ({ op, supported: false, reason: NOT_EDITED }))

const unsupported = (reason: string): Unsupported => ({ status: 'unsupported', edit: null, reason })
export const editPdf = async (): Promise<Unsupported> => unsupported(NOT_EDITED)

const FILTER_OF_ATTACHMENTS = /\/EFF\s*\/(?!Identity\b)/
const FILTER_OF_CONTENT = /\/StmF\s*\/(?!Identity\b)/
/** More than the dictionary of a lock has on either side of an entry. */
const AROUND = 4_096

/** PDFium opens such a file without its password, and gives the attachments as they are locked. */
function locksOnlyAttachments({ buffer, byteOffset, byteLength }: Uint8Array): boolean {
  const file = Buffer.from(buffer, byteOffset, byteLength)
  for (let at = file.indexOf('/EFF'); at >= 0; at = file.indexOf('/EFF', at + 1)) {
    const lock = file.toString('latin1', Math.max(0, at - AROUND), at + AROUND)
    if (FILTER_OF_ATTACHMENTS.test(lock) && !FILTER_OF_CONTENT.test(lock)) return true
  }
  return false
}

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

function readContent(pdfium: Pdfium, pdf: OpenPdf, find: ReadRequest['find']): PdfContent {
  const findOn = find && finderOf(find)
  const pages = Array.from({ length: pdf.pages }, (_, index) =>
    withPage(pdfium, pdf, index, (page) => {
      const { content, lines, widgets } = readPage(pdfium, pdf, page, index)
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

export async function readPdf(
  source: Uint8Array,
  { password, find }: Omit<ReadRequest, 'source'>,
): Promise<ReadAnswer> {
  try {
    return await withPdfium((pdfium) =>
      withPdf(pdfium, source, password, (pdf): ReadAnswer => {
        if (pdfium.EPDF_IsEncrypted(pdf.document) && locksOnlyAttachments(source))
          return unsupported('Only the files that are attached to the PDF are locked.')
        return { status: 'done', format: 'pdf', content: readContent(pdfium, pdf, find) }
      }),
    )
  } catch (error) {
    return refusalOf(error, password)
  }
}
