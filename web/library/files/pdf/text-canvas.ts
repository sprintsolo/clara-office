import { fontCoversText } from '../../../../apps/pdf/src/main/font-cmap'
import { isWrittenFromTheRight } from '../../../pdf/draw-fields'
import { lettersDrawnFor } from '../../../pdf/drawn-letters'
import { withPdfium, withRoom, type Pdfium } from '../../pdf/pdfium'
import type { PdfRect } from '../contract'
import { loadKoreanFont, loadStandIn } from './own-fonts'
import { pngOf } from './pixels'
import { rectFrom } from './rects'
import { Unusable } from './rule'

type Matrix = [number, number, number, number, number, number]
type Drawn = { text: string; object: number }

const [TRUETYPE, WITH_ALL_LETTERS, BGRA, OPAQUE, TRANSPARENT] = [2, true, 4, 255, 0]
const BYTES_OF_A_PIXEL = 4
const FONT = /^(600 )?([\d.]+)px /
const A_PIXEL = 1

function fontFor(text: string, isBold: boolean): Buffer {
  const fonts = [loadStandIn('arial', isBold ? 'Bold' : 'Regular')!, loadKoreanFont()]
  const font = fonts.find((each) => fontCoversText(each, text))
  if (font) return font
  const missing = [...new Set(text)].filter(
    (letter) => !fonts.some((each) => fontCoversText(each, letter)),
  )
  const which = missing.length ? missing.join(' ') : 'all letters together'
  throw new Unusable(`no font here can write ${which} of ${JSON.stringify(text)}.`)
}

/** One document for all canvases, so that PDFium reads each font once. */
class Drawer {
  readonly #document: number
  readonly #fonts = new Map<Buffer, number>()
  constructor(readonly pdfium: Pdfium) {
    this.#document = pdfium.FPDF_CreateNewDocument()
  }

  #loaded(font: Buffer): number {
    const known = this.#fonts.get(font)
    if (known) return known
    const loaded = withRoom(this.pdfium, font.length, (start) => {
      this.pdfium.memory.HEAPU8.set(font, start)
      return this.pdfium.FPDFText_LoadFont(
        this.#document,
        start,
        font.length,
        TRUETYPE,
        WITH_ALL_LETTERS,
      )
    })
    this.#fonts.set(font, loaded)
    return loaded
  }

  text(text: string, size: number, isBold: boolean): { object: number; middle: number } {
    const { pdfium } = this
    const font = this.#loaded(fontFor(text, isBold))
    const object = pdfium.FPDFPageObj_CreateTextObj(this.#document, font, size)
    const letters = Buffer.from(`${text}\0`, 'utf16le')
    withRoom(pdfium, letters.length, (start) => {
      pdfium.memory.HEAPU8.set(letters, start)
      pdfium.FPDFText_SetText(object, start)
    })
    const [ascent, descent] = withRoom(pdfium, 2 * 4, (start) => {
      pdfium.FPDFFont_GetAscent(font, size, start)
      pdfium.FPDFFont_GetDescent(font, size, start + 4)
      return pdfium.memory.HEAPF32.slice(start >> 2, (start >> 2) + 2) as unknown as PdfRect
    })
    return { object, middle: (size * (ascent + descent)) / (ascent - descent) / 2 }
  }

  boundsOf = (object: number): PdfRect =>
    rectFrom(this.pdfium, (start) =>
      this.pdfium.FPDFPageObj_GetBounds(object, start, start + 12, start + 8, start + 4),
    )!

  place(object: number, matrix: Matrix): void {
    withRoom(this.pdfium, matrix.length * 4, (start) => {
      this.pdfium.memory.HEAPF32.set(matrix, start >> 2)
      this.pdfium.FPDFPageObj_SetMatrix(object, start)
    })
  }

  picture(width: number, height: number, drawn: readonly Drawn[]): string {
    const { pdfium } = this
    const page = pdfium.FPDFPage_New(this.#document, 0, width, height)
    for (const { object } of drawn) pdfium.FPDFPage_InsertObject(page, object)
    const bitmap = pdfium.FPDFBitmap_CreateEx(width, height, BGRA, 0, 0)
    pdfium.FPDFBitmap_FillRect(bitmap, 0, 0, width, height, TRANSPARENT)
    pdfium.FPDF_RenderPageBitmap(bitmap, page, 0, 0, width, height, 0, 0)
    pdfium.assertEnoughMemory()
    const start = pdfium.FPDFBitmap_GetBuffer(bitmap)
    const pixels = pdfium.memory.HEAPU8.slice(start, start + width * height * BYTES_OF_A_PIXEL)
    pdfium.FPDFBitmap_Destroy(bitmap)
    pdfium.FPDF_ClosePage(page)
    pdfium.FPDFPage_Delete(this.#document, 0)
    for (let at = 0; at < pixels.length; at += BYTES_OF_A_PIXEL)
      [pixels[at], pixels[at + 2]] = [pixels[at + 2]!, pixels[at]!]
    return pngOf({ rgba: pixels, width, height })
  }
}

const areApart = (a: PdfRect, b: PdfRect) =>
  a[2] <= b[0] || b[2] <= a[0] || a[3] <= b[1] || b[3] <= a[1]

/** What GenOffice draws its watermarks, headers and footers with. */
class TextCanvas {
  width = 0
  height = 0
  font = ''
  fillStyle = ''
  textAlign: 'left' | 'center' | 'right' = 'left'
  textBaseline = 'middle'
  #matrix: Matrix = [1, 0, 0, 1, 0, 0]
  readonly #drawn: Drawn[] = []
  constructor(readonly drawer: Drawer) {}

  getContext = () => this

  #change(by: Matrix): void {
    const [a, b, c, d, e, f] = this.#matrix
    const [a2, b2, c2, d2, e2, f2] = by
    this.#matrix = [
      ...([a * a2 + c * b2, b * a2 + d * b2, a * c2 + c * d2, b * c2 + d * d2] as const),
      ...([a * e2 + c * f2 + e, b * e2 + d * f2 + f] as const),
    ]
  }
  translate = (x: number, y: number) => this.#change([1, 0, 0, 1, x, y])
  scale = (x: number, y: number) => this.#change([x, 0, 0, y, 0, 0])
  rotate = (angle: number) =>
    this.#change([Math.cos(angle), Math.sin(angle), -Math.sin(angle), Math.cos(angle), 0, 0])

  #textObject(given: string) {
    const text = lettersDrawnFor(given)
    if (isWrittenFromTheRight(text))
      throw new Unusable(
        `${JSON.stringify(text)} is written from the right, which is not possible.`,
      )
    const [, isBold, size] = FONT.exec(this.font)!
    const { object, middle } = this.drawer.text(text, Number(size), !!isBold)
    const [left, , right] = this.drawer.boundsOf(object)
    return { text, object, middle, width: right - left }
  }

  measureText(text: string): { width: number } {
    const { object, width } = this.#textObject(text)
    this.drawer.pdfium.FPDFPageObj_Destroy(object)
    return { width }
  }

  fillText(given: string, x: number, y: number): void {
    const { text, object, middle, width } = this.#textObject(given)
    const start = x - { left: 0, center: width / 2, right: width }[this.textAlign]
    const base = y + middle
    const [a, b, c, d, e, f] = this.#matrix
    this.drawer.place(object, [
      ...([a, -b, -c, d] as const),
      ...([a * start + c * base + e, this.height - (b * start + d * base + f)] as const),
    ])
    const [red, green, blue] = Buffer.from(this.fillStyle.slice(1), 'hex')
    this.drawer.pdfium.FPDFPageObj_SetFillColor(object, red!, green!, blue!, OPAQUE)
    this.#drawn.push({ text, object })
  }

  #assertRoom(): void {
    const all = this.#drawn.map((each) => ({ ...each, rect: this.drawer.boundsOf(each.object) }))
    for (const [index, { text, rect }] of all.entries()) {
      const [left, bottom, right, top] = rect
      const isCut =
        left < -A_PIXEL ||
        bottom < -A_PIXEL ||
        right > this.width + A_PIXEL ||
        top > this.height + A_PIXEL
      if (isCut)
        throw new Unusable(
          `a page has no room for ${JSON.stringify(text)}, and would cut it off. Pass a shorter or smaller text, or turn a watermark by another "angle".`,
        )
      const other = all.slice(index + 1).find((each) => !areApart(rect, each.rect))
      if (other)
        throw new Unusable(
          `${JSON.stringify(text)} and ${JSON.stringify(other.text)} would lie over each other. Pass shorter or smaller texts.`,
        )
    }
  }

  toDataURL(): string {
    this.#assertRoom()
    return `data:image/png;base64,${this.drawer.picture(this.width, this.height, this.#drawn)}`
  }
}

/** Runs code of GenOffice's screen that draws texts on canvases of the page. */
export const withTextCanvas = <Result>(draw: () => Result): Promise<Result> =>
  withPdfium((pdfium) => {
    const drawer = new Drawer(pdfium)
    const before = Object.getOwnPropertyDescriptor(globalThis, 'document')
    const document = { createElement: () => new TextCanvas(drawer) }
    Object.defineProperty(globalThis, 'document', { value: document, configurable: true })
    try {
      return draw()
    } finally {
      if (before) Object.defineProperty(globalThis, 'document', before)
      else Reflect.deleteProperty(globalThis, 'document')
    }
  })
