import { withPdf, type OpenPdf } from '../../pdf/open'
import { withPdfium, withRoom, type Pdfium } from '../../pdf/pdfium'
import type { PdfContent, PdfRect } from '../contract'
import type { Widget } from './fields'
import { unsignedCodeOf, HIGHEST_LETTER, type Line } from './lines'
import { around, rectFrom } from './rects'
import { readContent } from './read'
import { signaturesOf } from './signatures'

export type LetterOnPage = { text: string; rect: PdfRect }
export type Picture = {
  width: number
  height: number
  pixelsInBgrx: Uint8Array
  pixelsOf(rect: PdfRect): PdfRect
}
export type CloseLook = {
  letters: readonly LetterOnPage[]
  unreadable: readonly PdfRect[]
  untagged: { letters: readonly PdfRect[]; others: number } | null
  picture: Picture
}
export type Look = {
  content: PdfContent
  widgets: readonly Widget[]
  /** All pictures of each page, also the small ones that the content leaves out. */
  pictures: readonly (readonly PdfRect[])[]
  closely: ReadonlyMap<number, CloseLook>
  opensWithoutPassword: boolean
  /** Whether a program that knows XFA makes the pages, and those in the file only say so. */
  isMadeByXfa: boolean
}

const LONGEST_SIDE = 1_000
const WHITE = 0xffffffff
const FORMTYPE_XFA_FULL = 2
const [NO_ALPHA, NO_FLAGS] = [0, 0]
const BYTES_OF_A_PIXEL = 4
const FPDF_PAGEOBJ_TEXT = 1

const SPACE_OR_SECOND_HALF_OF_A_LETTER = /^[\s\udc00-\udfff]$/
const lettersIn = (lines: readonly Line[]): LetterOnPage[] =>
  lines.flatMap(({ text, letters }) =>
    letters.flatMap(({ at, rect }) => {
      const letter = String.fromCodePoint(text.codePointAt(at)!)
      return SPACE_OR_SECOND_HALF_OF_A_LETTER.test(letter) ? [] : { text: letter, rect }
    }),
  )

const objectsOn = (pdfium: Pdfium, page: number): number[] =>
  Array.from({ length: pdfium.FPDFPage_CountObjects(page) }, (_, index) =>
    pdfium.FPDFPage_GetObject(page, index),
  )

function untaggedOn(pdfium: Pdfium, page: number): CloseLook['untagged'] {
  const known = new Map<number, boolean>()
  const isTagged = (object: number) => {
    const found = known.get(object) ?? pdfium.FPDFPageObj_GetMarkedContentID(object) >= 0
    known.set(object, found)
    return found
  }
  const others = objectsOn(pdfium, page).filter(
    (object) => pdfium.FPDFPageObj_GetType(object) !== FPDF_PAGEOBJ_TEXT && !isTagged(object),
  )
  const text = pdfium.FPDFText_LoadPage(page)
  const letters: PdfRect[] = []
  for (let index = 0; index < pdfium.FPDFText_CountChars(text); index++) {
    const object = pdfium.FPDFText_GetTextObject(text, index)
    const code = unsignedCodeOf(pdfium, text, index)
    const isShown = code <= HIGHEST_LETTER && String.fromCodePoint(code).trim()
    if (!object || !isShown || isTagged(object)) continue
    const rect = rectFrom(pdfium, (at) => pdfium.FPDFText_GetLooseCharBox(text, index, at))
    if (rect) letters.push(rect)
  }
  pdfium.FPDFText_ClosePage(text)
  return [...known.values()].includes(true) ? { letters, others: others.length } : null
}

function unreadableOn(pdfium: Pdfium, page: number): PdfRect[] {
  const text = pdfium.FPDFText_LoadPage(page)
  const all = Array.from({ length: pdfium.FPDFText_CountChars(text) }, (_, index) => index).flatMap(
    (index) => {
      if (unsignedCodeOf(pdfium, text, index) !== 0) return []
      const rect = rectFrom(pdfium, (at) => pdfium.FPDFText_GetLooseCharBox(text, index, at))
      return rect ? [rect] : []
    },
  )
  pdfium.FPDFText_ClosePage(text)
  return all
}

function pictureWithoutAnnotations(pdfium: Pdfium, page: number): Picture {
  const [wide, high] = [pdfium.FPDF_GetPageWidthF(page), pdfium.FPDF_GetPageHeightF(page)]
  const scale = LONGEST_SIDE / Math.max(wide, high)
  const [width, height] = [wide, high].map((side) => Math.max(1, Math.round(side * scale))) as [
    number,
    number,
  ]
  const deviceOf = (x: number, y: number): [number, number] =>
    withRoom(pdfium, 2 * 4, (start) => {
      pdfium.FPDF_PageToDevice(page, 0, 0, width, height, 0, x, y, start, start + 4)
      return [pdfium.memory.HEAP32[start >> 2]!, pdfium.memory.HEAP32[(start >> 2) + 1]!]
    })
  const FAR = 1_000
  const [origin, right, up] = [deviceOf(0, 0), deviceOf(FAR, 0), deviceOf(0, FAR)]
  const pixelsOf = ([x1, y1, x2, y2]: PdfRect): PdfRect => {
    const corner = (x: number, y: number): PdfRect => {
      const [column, row] = [0, 1].map(
        (axis) =>
          origin[axis]! +
          ((right[axis]! - origin[axis]!) * x + (up[axis]! - origin[axis]!) * y) / FAR,
      ) as [number, number]
      return [column, row, column, row]
    }
    return around([corner(x1, y1), corner(x2, y2)])
  }
  const bitmap = pdfium.FPDFBitmap_Create(width, height, NO_ALPHA)
  pdfium.FPDFBitmap_FillRect(bitmap, 0, 0, width, height, WHITE)
  pdfium.FPDF_RenderPageBitmap(bitmap, page, 0, 0, width, height, 0, NO_FLAGS)
  pdfium.assertEnoughMemory()
  const start = pdfium.FPDFBitmap_GetBuffer(bitmap)
  const pixels = pdfium.memory.HEAPU8.slice(start, start + width * height * BYTES_OF_A_PIXEL)
  pdfium.FPDFBitmap_Destroy(bitmap)
  return { width, height, pixelsInBgrx: pixels, pixelsOf }
}

function opens(pdfium: Pdfium, file: Uint8Array): boolean {
  try {
    return withPdf(pdfium, file, undefined, () => true)
  } catch {
    pdfium.assertEnoughMemory()
    return false
  }
}

export async function lookAt(
  file: Uint8Array,
  password: string | undefined,
  pagesToSeeClosely: ReadonlySet<number>,
): Promise<Look> {
  const signatures = await signaturesOf(file)
  return withPdfium((pdfium) => {
    const opensWithoutPassword = !password || opens(pdfium, file)
    return withPdf(pdfium, file, password, (pdf: OpenPdf) => {
      const allWidgets: Widget[] = []
      const allPictures: (readonly PdfRect[])[] = []
      const closely = new Map<number, CloseLook>()
      const content = readContent(pdfium, pdf, {
        signatures,
        look: (page, index, { lines, widgets, pictures }) => {
          allWidgets.push(...widgets)
          allPictures.push(pictures)
          if (pagesToSeeClosely.has(index))
            closely.set(index, {
              letters: lettersIn(lines),
              unreadable: unreadableOn(pdfium, page),
              untagged: untaggedOn(pdfium, page),
              picture: pictureWithoutAnnotations(pdfium, page),
            })
        },
      })
      const isMadeByXfa = pdfium.FPDF_GetFormType(pdf.document) === FORMTYPE_XFA_FULL
      return {
        content,
        widgets: allWidgets,
        pictures: allPictures,
        closely,
        opensWithoutPassword,
        isMadeByXfa,
      }
    })
  })
}
