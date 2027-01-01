import { transformRect, walkPageText } from '../../../../apps/pdf/src/main/form-text'
import type { Pdfium } from '../../pdf/pdfium'
import type { PdfRect } from '../contract'
import { rectFrom, rounded } from './rects'

const PICTURE = 3

export type PictureOnPage = { object: number; rect: PdfRect }

export function picturesOn(pdfium: Pdfium, page: number): PictureOnPage[] {
  const found: PictureOnPage[] = []
  const functions = pdfium.memory as unknown as Parameters<typeof walkPageText>[0]
  walkPageText(functions, page, PICTURE, ({ obj, chain, toPage }) => {
    const rect = rectFrom(pdfium, (start) =>
      pdfium.FPDFPageObj_GetBounds(obj, start, start + 12, start + 8, start + 4),
    )
    if (rect)
      found.push({
        object: obj,
        rect: chain.length ? rounded(transformRect([...rect], toPage)) : rect,
      })
  })
  return found
}
