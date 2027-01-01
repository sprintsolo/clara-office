import type { Pdfium } from '../../apps/pdf/src/main/text-edit'
import type { Picture } from '../library/files/pdf/look'
import type { Rect } from '../pdf/redact/rects'
import { loadPdfium } from './pdf-pdfium'

type PdfiumThatHides = Pdfium & {
  _FPDFPageObj_SetIsActive(object: number, isActive: number): number
}

export const LONGEST_SIDE = 1_000
const FAR = 1_000
const FPDF_ANNOT = 1
const BGRX = 3
const WHITE = 0xffffffff
const BYTES_OF_PIXEL = 4
const BYTES_OF_RECT = 16

export class DrawnPage {
  readonly #pdfium: PdfiumThatHides
  readonly #page: number
  readonly #room: number
  readonly longestSide: number
  readonly #size: readonly [width: number, height: number]

  constructor(pdfium: PdfiumThatHides, page: number, room: number) {
    this.#pdfium = pdfium
    this.#page = page
    this.#room = room
    const sides = [pdfium._FPDF_GetPageWidthF(page), pdfium._FPDF_GetPageHeightF(page)] as const
    this.longestSide = Math.max(...sides)
    const scale = LONGEST_SIDE / this.longestSide
    this.#size = [
      Math.max(1, Math.round(sides[0] * scale)),
      Math.max(1, Math.round(sides[1] * scale)),
    ]
  }

  letters(): { rect: Rect; object: number }[] {
    const pdfium = this.#pdfium
    const text = pdfium._FPDFText_LoadPage(this.#page)
    try {
      return Array.from({ length: pdfium._FPDFText_CountChars(text) }, (_, i) => i).flatMap((i) => {
        if (!pdfium._FPDFText_GetLooseCharBox(text, i, this.#room)) return []
        const at = this.#room >> 2
        const [left, top, right, bottom] = pdfium.HEAPF32.slice(at, at + 4)
        const object = pdfium._FPDFText_GetTextObject(text, i)
        return object ? [{ rect: [left!, bottom!, right!, top!] as const, object }] : []
      })
    } finally {
      pdfium._FPDFText_ClosePage(text)
    }
  }

  hide(objects: Iterable<number>): void {
    for (const object of objects) this.#pdfium._FPDFPageObj_SetIsActive(object, 0)
  }

  picture({ withAnnotations }: { withAnnotations: boolean }): Picture {
    const pdfium = this.#pdfium
    const [width, height] = this.#size
    const bitmap = pdfium._FPDFBitmap_CreateEx(width, height, BGRX, 0, 0)
    try {
      pdfium._FPDFBitmap_FillRect(bitmap, 0, 0, width, height, WHITE)
      const flags = withAnnotations ? FPDF_ANNOT : 0
      pdfium._FPDF_RenderPageBitmap(bitmap, this.#page, 0, 0, width, height, 0, flags)
      const start = pdfium._FPDFBitmap_GetBuffer(bitmap)
      const pixelsInBgrx = pdfium.HEAPU8.slice(start, start + width * height * BYTES_OF_PIXEL)
      return { width, height, pixelsInBgrx, pixelsOf: this.#toPixels() }
    } finally {
      pdfium._FPDFBitmap_Destroy(bitmap)
    }
  }

  #toPixels(): Picture['pixelsOf'] {
    const [zero, right, up] = [this.#pixelAt(0, 0), this.#pixelAt(FAR, 0), this.#pixelAt(0, FAR)]
    const along = (axis: 0 | 1, x: number, y: number) =>
      zero[axis] + ((right[axis] - zero[axis]) * x + (up[axis] - zero[axis]) * y) / FAR
    return ([x1, y1, x2, y2]) => {
      const columns = [along(0, x1, y1), along(0, x2, y2)]
      const rows = [along(1, x1, y1), along(1, x2, y2)]
      return [Math.min(...columns), Math.min(...rows), Math.max(...columns), Math.max(...rows)]
    }
  }

  #pixelAt(x: number, y: number): [column: number, row: number] {
    const pdfium = this.#pdfium
    const [room, [width, height]] = [this.#room, this.#size]
    pdfium._FPDF_PageToDevice(this.#page, 0, 0, width, height, 0, x, y, room, room + 4)
    return [pdfium.HEAP32[room >> 2]!, pdfium.HEAP32[(room >> 2) + 1]!]
  }
}

export async function lookAtPages<T>(
  file: Uint8Array,
  pages: Iterable<number>,
  look: (page: DrawnPage, index: number) => T,
): Promise<Map<number, T>> {
  const { chainPdfium, withDocument } = await import('../../apps/pdf/src/main/text-edit')
  return chainPdfium(async () => {
    const pdfium = (await loadPdfium()) as PdfiumThatHides
    return withDocument(pdfium, file, async (document) => {
      const room = pdfium._malloc(BYTES_OF_RECT)
      const seen = new Map<number, T>()
      try {
        for (const index of pages) {
          const page = pdfium._FPDF_LoadPage(document, index)
          try {
            seen.set(index, look(new DrawnPage(pdfium, page, room), index))
          } finally {
            pdfium._FPDF_ClosePage(page)
          }
        }
        return seen
      } finally {
        pdfium._free(room)
      }
    })
  })
}
