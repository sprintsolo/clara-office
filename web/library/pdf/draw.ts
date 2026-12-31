import { crc32, deflateSync } from 'node:zlib'
import { annotationsOn } from './annotations'
import { connectKoreanFont } from './fonts'
import { withPage, withPdf, type OpenPdf } from './open'
import {
  MOST_BYTES,
  nameOfFont,
  TooLargeForPdfium,
  utf16,
  utf8,
  withPdfium,
  type Pdfium,
} from './pdfium'

const DOTS_PER_INCH_OF_DOCS_EXPORT = 192
const POINTS_PER_INCH = 72
const WHITE = 0xffffffff
const WITH_ANNOTATIONS = 0x01
const RED_FIRST = 0x10
const NO_ALPHA = 0
const NO_HIGHLIGHT = 0
/** By their numbers in fpdf_annot.h and fpdf_edit.h. */
const FREE_TEXT = 3
const [HIDDEN, NO_VIEW] = [1 << 1, 1 << 5]
const [TEXT, PATH, FORM] = [1, 2, 5]
const INVISIBLE = 3
const BYTES_OF_A_PIXEL = 4

export type DrawnPage = {
  page: number
  bytes: Uint8Array
  substitutedFonts: readonly { wanted: string; used: string }[]
  lacksLetters: boolean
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
    Math.max(1, Math.round((points / POINTS_PER_INCH) * DOTS_PER_INCH_OF_DOCS_EXPORT))
  const width = pixels(pdfium.FPDF_GetPageWidthF(page))
  const height = pixels(pdfium.FPDF_GetPageHeightF(page))
  const bytes = width * height * BYTES_OF_A_PIXEL
  const bitmap = bytes < MOST_BYTES && pdfium.FPDFBitmap_Create(width, height, NO_ALPHA)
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
    const drawn = pdfium.memory.HEAPU8.subarray(start, start + bytes)
    return pngOf(drawn, width, height)
  } finally {
    pdfium.FPDFBitmap_Destroy(bitmap)
  }
}

const isShown = (letter: number) =>
  letter <= 0x10ffff && /[^\s\p{C}]/u.test(String.fromCodePoint(letter))
const isNotInFile = (pdfium: Pdfium, font: number) => !pdfium.FPDFFont_GetIsEmbedded(font)
const hasGlyph = (pdfium: Pdfium, font: number, letter: number) =>
  Boolean(pdfium.FPDFFont_GetGlyphPath(font, letter, 1))

type Fonts = Pick<DrawnPage, 'substitutedFonts' | 'lacksLetters'>

const substituted = (pdfium: Pdfium, fonts: readonly number[]): Fonts['substitutedFonts'] =>
  fonts
    .filter((font) => isNotInFile(pdfium, font))
    .map((font) => ({
      wanted: nameOfFont(pdfium, font),
      used: utf8(pdfium, (start, bytes) => pdfium.FPDFFont_GetFamilyName(font, start, bytes)),
    }))

function fontsOfText(pdfium: Pdfium, page: number): Fonts {
  const lettersByFont = new Map<number, Set<number>>()
  const text = pdfium.FPDFText_LoadPage(page)
  for (let index = 0; index < pdfium.FPDFText_CountChars(text); index++) {
    const object = pdfium.FPDFText_GetTextObject(text, index)
    if (!object || pdfium.FPDFTextObj_GetTextRenderMode(object) === INVISIBLE) continue
    const font = pdfium.FPDFTextObj_GetFont(object)
    if (!font) continue
    if (!lettersByFont.has(font)) lettersByFont.set(font, new Set())
    lettersByFont.get(font)!.add(pdfium.FPDFText_GetUnicode(text, index))
  }
  const found = {
    substitutedFonts: substituted(pdfium, [...lettersByFont.keys()]),
    lacksLetters: [...lettersByFont].some(
      ([font, letters]) =>
        isNotInFile(pdfium, font) &&
        [...letters].some((letter) => isShown(letter) && !hasGlyph(pdfium, font, letter)),
    ),
  }
  pdfium.FPDFText_ClosePage(text)
  return found
}

type Drawn = { kind: number; font: number }

function drawnBy(pdfium: Pdfium, object: number): Drawn[] {
  const kind = pdfium.FPDFPageObj_GetType(object)
  if (kind !== FORM) return [{ kind, font: kind === TEXT ? pdfium.FPDFTextObj_GetFont(object) : 0 }]
  return Array.from({ length: pdfium.FPDFFormObj_CountObjects(object) }, (_, index) =>
    drawnBy(pdfium, pdfium.FPDFFormObj_GetObject(object, index)),
  ).flat()
}

const NORMAL_LOOK = 0

/** PDFium draws the other ones itself once the page is open, and no longer says so. */
function commentsWithLook(pdfium: Pdfium, { document }: OpenPdf, page: number): Set<number> {
  const count = pdfium.EPDFPage_GetAnnotCountRaw(document, page)
  const all = Array.from({ length: count }, (_, index) => index)
  return new Set(
    all.filter((index) => {
      const annotation = pdfium.EPDFPage_GetAnnotRaw(document, page, index)
      if (!annotation) return false
      const hasLook = pdfium.EPDFAnnot_HasAppearanceStream(annotation, NORMAL_LOOK)
      pdfium.FPDFPage_CloseAnnot(annotation)
      return hasLook
    }),
  )
}

function fontsOfComment(pdfium: Pdfium, annotation: number, hasLook: boolean): Fonts {
  if (pdfium.FPDFAnnot_GetFlags(annotation) & (HIDDEN | NO_VIEW))
    return { substitutedFonts: [], lacksLetters: false }
  const count = Math.max(0, pdfium.FPDFAnnot_GetObjectCount(annotation))
  const drawn = Array.from({ length: count }, (_, index) =>
    drawnBy(pdfium, pdfium.FPDFAnnot_GetObject(annotation, index)),
  ).flat()
  const fonts = [...new Set(drawn.flatMap(({ font }) => font || []))]
  const isTextKnown =
    pdfium.FPDFAnnot_GetSubtype(annotation) === FREE_TEXT &&
    (fonts.length > 0 || !hasLook) &&
    drawn.every(({ kind }) => kind === TEXT || kind === PATH) &&
    fonts.every((font) => isNotInFile(pdfium, font))
  const text = isTextKnown
    ? utf16(pdfium, (start, bytes) =>
        pdfium.FPDFAnnot_GetStringValue(annotation, 'Contents', start, bytes),
      )
    : ''
  return {
    substitutedFonts: substituted(pdfium, fonts),
    lacksLetters: Array.from(text, (letter) => letter.codePointAt(0)!).some(
      (letter) => isShown(letter) && !fonts.some((font) => hasGlyph(pdfium, font, letter)),
    ),
  }
}

function fontsNotInFile(pdfium: Pdfium, page: number, withLook: ReadonlySet<number>): Fonts {
  const all = [
    fontsOfText(pdfium, page),
    ...annotationsOn(pdfium, page, (annotation, index) =>
      fontsOfComment(pdfium, annotation, withLook.has(index)),
    ),
  ]
  return {
    substitutedFonts: all.flatMap(({ substitutedFonts }) => substitutedFonts),
    lacksLetters: all.some(({ lacksLetters }) => lacksLetters),
  }
}

export const drawPages = (
  file: Uint8Array,
  password: string | undefined,
  choose: (pages: number) => readonly number[],
): Promise<DrawnPage[]> =>
  withPdfium((pdfium) => {
    connectKoreanFont(pdfium)
    return withPdf(pdfium, file, password, (pdf) => {
      pdfium.FPDF_SetFormFieldHighlightAlpha(pdf.form, NO_HIGHLIGHT)
      return choose(pdf.pages).map((index) => {
        const withLook = commentsWithLook(pdfium, pdf, index)
        return withPage(pdfium, pdf, index, (page) => ({
          page: index,
          bytes: pictureOf(pdfium, pdf, page, index),
          ...fontsNotInFile(pdfium, page, withLook),
        }))
      })
    })
  })
