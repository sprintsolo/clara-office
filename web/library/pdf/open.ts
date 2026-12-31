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
  form: number
  pages: number
}

/** PDFium takes the password up to its first zero, and so no lock opens with one. */
const END = '\0'
/** ISO 32000-2, 7.6.4.3.3: the rest does not count. PDFium takes minutes for a very long one. */
const MOST_BYTES_OF_PASSWORD = 127
/** PDFDocEncoding from 0x80 to 0xa0 (ISO 32000-2, D.2). Behind that it is Latin-1. */
const [FIRST_OWN, OWN_LETTERS] = [0x80, '•†‡…—–ƒ⁄‹›−‰„“”‘’‚™ﬁﬂŁŒŠŸŽıłœšž\ufffd€']

function inPdfDocEncoding(password: string): Buffer | undefined {
  const codes = Array.from(password, (letter) => {
    const own = OWN_LETTERS.indexOf(letter)
    return own < 0 ? letter.codePointAt(0)! : FIRST_OWN + own
  })
  return codes.every((code) => code <= 0xff) ? Buffer.from(codes) : undefined
}

/** Locks before AES-256 take PDFDocEncoding, and AES-256 the normalized text (RFC 4013). */
function waysToWrite(password: string): Buffer[] {
  const ways = [password, password.normalize('NFKC')]
    .flatMap((text) => [Buffer.from(text), inPdfDocEncoding(text) ?? []].flat())
    .map((way) => way.subarray(0, MOST_BYTES_OF_PASSWORD))
  return [...new Map(ways.map((way) => [way.toString('hex'), way])).values()]
}

const load = (pdfium: Pdfium, file: number, length: number, password: Buffer): number =>
  withRoom(pdfium, password.length + END.length, (start) => {
    pdfium.memory.HEAPU8.set([...password, 0], start)
    return pdfium.memory._FPDF_LoadMemDocument(file, length, start)
  })

function opened(pdfium: Pdfium, file: number, length: number, password: string): number {
  for (const way of waysToWrite(password)) {
    const document = load(pdfium, file, length, way)
    if (document) return document
    const error = pdfium.FPDF_GetLastError()
    pdfium.assertEnoughMemory()
    if (error !== PASSWORD) throw new NotOpened(obstacle(error, password))
  }
  throw new NotOpened(obstacle(PASSWORD, password))
}

export const withPdf = <T>(
  pdfium: Pdfium,
  file: Uint8Array,
  password: string | undefined,
  use: (pdf: OpenPdf) => T,
): T =>
  withRoom(pdfium, file.length || 1, (start) => {
    pdfium.memory.HEAPU8.set(file, start)
    const document = opened(pdfium, start, file.length, password ?? '')
    if (password?.includes(END) && pdfium.EPDF_IsEncrypted(document))
      throw new NotOpened('wrong password')
    const callbacks = pdfium.PDFiumExt_OpenFormFillInfo()
    const form = pdfium.PDFiumExt_InitFormFillEnvironment(document, callbacks)
    try {
      const pages = pdfium.FPDF_GetPageCount(document)
      if (!pages) throw new NotOpened('damage')
      return use({ document, form, pages })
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
