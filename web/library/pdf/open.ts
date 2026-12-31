import { withRoom, type Pdfium } from './pdfium'

export type Obstacle = 'missing password' | 'wrong password' | 'lock without a password' | 'damage'

export class NotOpened extends Error {
  constructor(readonly obstacle: Obstacle) {
    super(`The PDF was not opened: ${obstacle}.`)
  }
}

/** The numbers that FPDF_GetLastError gives in fpdfview.h. */
const [PASSWORD, SECURITY] = [4, 5]

function obstacle(error: number, password: string): Obstacle {
  if (error === PASSWORD) return password ? 'wrong password' : 'missing password'
  return error === SECURITY ? 'lock without a password' : 'damage'
}

export type OpenPdf = {
  document: number
  /** What the functions for form fields take beside a page or an annotation. */
  form: number
  pages: number
}

/** Opens the file with the password that opens it or with that of its owner. */
export const withPdf = <T>(
  pdfium: Pdfium,
  file: Uint8Array,
  password: string | undefined,
  use: (pdf: OpenPdf) => T,
): T =>
  withRoom(pdfium, file.length || 1, (start) => {
    pdfium.memory.HEAPU8.set(file, start)
    const document = pdfium.FPDF_LoadMemDocument(start, file.length, password ?? '')
    if (!document) {
      const error = pdfium.FPDF_GetLastError()
      pdfium.assertEnoughMemory()
      throw new NotOpened(obstacle(error, password ?? ''))
    }
    const callbacks = pdfium.PDFiumExt_OpenFormFillInfo()
    const form = pdfium.PDFiumExt_InitFormFillEnvironment(document, callbacks)
    try {
      return use({ document, form, pages: pdfium.FPDF_GetPageCount(document) })
    } finally {
      pdfium.PDFiumExt_ExitFormFillEnvironment(form)
      pdfium.PDFiumExt_CloseFormFillInfo(callbacks)
      pdfium.FPDF_CloseDocument(document)
    }
  })

export class PageNotRead extends Error {
  constructor(readonly page: number) {
    super(`Page ${page + 1} of the PDF can not be read.`)
  }
}

export function withPage<T>(
  pdfium: Pdfium,
  { document, form }: OpenPdf,
  index: number,
  use: (page: number) => T,
): T {
  const page = pdfium.FPDF_LoadPage(document, index)
  if (!page) {
    pdfium.assertEnoughMemory()
    throw new PageNotRead(index)
  }
  pdfium.FORM_OnAfterLoadPage(page, form)
  try {
    const result = use(page)
    pdfium.assertEnoughMemory()
    return result
  } finally {
    pdfium.FORM_OnBeforeClosePage(page, form)
    pdfium.FPDF_ClosePage(page)
  }
}
