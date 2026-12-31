import { crc32, deflateSync } from 'node:zlib'
import { connectKoreanFont } from './fonts'
import { withPage, withPdf, type OpenPdf } from './open'
import { nameOfFont, TooLargeForPdfium, utf8, withPdfium, type Pdfium } from './pdfium'

const DOTS_PER_INCH_OF_DOCS_EXPORT = 192
const POINTS_PER_INCH = 72
const WHITE = 0xffffffff
const WITH_ANNOTATIONS = 0x01
const RED_FIRST = 0x10
const NO_ALPHA = 0
const NO_HIGHLIGHT = 0

export type DrawnPage = {
  page: number
  bytes: Uint8Array
  /** Fonts that the file names and does not have, and what the text was drawn in. */
  substitutedFonts: readonly { wanted: string; used: string }[]
  /** Whether it has text in such a font that has no letters for it here. */
  lacksText: boolean
}

function chunk(type: string, data: Uint8Array): Buffer {
  const name = Buffer.from(type, 'latin1')
  const [length, checksum] = [Buffer.alloc(4), Buffer.alloc(4)]
  length.writeUInt32BE(data.length)
  checksum.writeUInt32BE(crc32(data, crc32(name)))
  return Buffer.concat([length, name, data, checksum])
}

function pngOf(pixels: Uint8Array, width: number, height: number): Uint8Array {
  const rows = Buffer.alloc((width * 3 + 1) * height)
  for (let y = 0, to = 0; y < height; y++) {
    to++
    for (let from = y * width * 4, end = from + width * 4; from < end; from += 4) {
      rows[to++] = pixels[from]!
      rows[to++] = pixels[from + 1]!
      rows[to++] = pixels[from + 2]!
    }
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width)
  header.writeUInt32BE(height, 4)
  header[8] = 8
  header[9] = 2
  return Buffer.concat([
    Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(rows)),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

function pictureOf(pdfium: Pdfium, { form }: OpenPdf, page: number, index: number): Uint8Array {
  const pixels = (points: number) =>
    Math.round((points / POINTS_PER_INCH) * DOTS_PER_INCH_OF_DOCS_EXPORT)
  const width = pixels(pdfium.FPDF_GetPageWidthF(page))
  const height = pixels(pdfium.FPDF_GetPageHeightF(page))
  const bitmap = pdfium.FPDFBitmap_Create(width, height, NO_ALPHA)
  if (!bitmap)
    throw new TooLargeForPdfium(
      `Page ${index + 1} is too large for a picture: it would have ${width} by ${height} pixels.`,
    )
  try {
    pdfium.FPDFBitmap_FillRect(bitmap, 0, 0, width, height, WHITE)
    const flags = WITH_ANNOTATIONS | RED_FIRST
    pdfium.FPDF_RenderPageBitmap(bitmap, page, 0, 0, width, height, 0, flags)
    pdfium.FPDF_FFLDraw(form, bitmap, page, 0, 0, width, height, 0, flags)
    pdfium.assertEnoughMemory()
    const start = pdfium.FPDFBitmap_GetBuffer(bitmap)
    const drawn = pdfium.memory.HEAPU8.subarray(start, start + width * height * 4)
    return pngOf(drawn, width, height)
  } finally {
    pdfium.FPDFBitmap_Destroy(bitmap)
  }
}

const isShown = (letter: number) =>
  letter <= 0x10ffff && /[^\s\p{C}]/u.test(String.fromCodePoint(letter))

function fontsNotInFile(
  pdfium: Pdfium,
  page: number,
): Pick<DrawnPage, 'substitutedFonts' | 'lacksText'> {
  const lettersByFont = new Map<number, Set<number>>()
  const text = pdfium.FPDFText_LoadPage(page)
  for (let index = 0; index < pdfium.FPDFText_CountChars(text); index++) {
    const object = pdfium.FPDFText_GetTextObject(text, index)
    const font = object && pdfium.FPDFTextObj_GetFont(object)
    if (!font) continue
    if (!lettersByFont.has(font)) lettersByFont.set(font, new Set())
    lettersByFont.get(font)!.add(pdfium.FPDFText_GetUnicode(text, index))
  }
  const fonts = [...lettersByFont].filter(([font]) => !pdfium.FPDFFont_GetIsEmbedded(font))
  const familyOf = (font: number) =>
    utf8(pdfium, (start, bytes) => pdfium.FPDFFont_GetFamilyName(font, start, bytes))
  const found = {
    substitutedFonts: fonts.map(([font]) => ({
      wanted: nameOfFont(pdfium, font),
      used: familyOf(font),
    })),
    lacksText: fonts.some(([font, letters]) =>
      [...letters].some(
        (letter) => isShown(letter) && !pdfium.FPDFFont_GetGlyphPath(font, letter, 1),
      ),
    ),
  }
  pdfium.FPDFText_ClosePage(text)
  return found
}

/** Draws the pages with their comments and with the values of their form fields. */
export const drawPages = (
  file: Uint8Array,
  password: string | undefined,
  choose: (pages: number) => readonly number[],
): Promise<DrawnPage[]> =>
  withPdfium((pdfium) => {
    connectKoreanFont(pdfium)
    return withPdf(pdfium, file, password, (pdf) => {
      pdfium.FPDF_SetFormFieldHighlightAlpha(pdf.form, NO_HIGHLIGHT)
      return choose(pdf.pages).map((index) =>
        withPage(pdfium, pdf, index, (page) => ({
          page: index,
          bytes: pictureOf(pdfium, pdf, page, index),
          ...fontsNotInFile(pdfium, page),
        })),
      )
    })
  })
