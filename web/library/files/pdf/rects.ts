import { withRoom, type Pdfium } from '../../pdf/pdfium'
import type { PdfRect } from '../contract'

export const rounded = ([left, bottom, right, top]: PdfRect): PdfRect => {
  const round = (points: number) => Math.round(points * 1_000) / 1_000
  return [round(left), round(bottom), round(right), round(top)]
}

export const distance = (a: PdfRect, b: PdfRect) =>
  Math.max(...a.map((side, index) => Math.abs(side - b[index]!)))

/** Reads an FS_RECTF, which is left, top, right, bottom, whichever of two sides is the greater. */
export function rectFrom(
  pdfium: Pdfium,
  write: (start: number) => boolean | number,
): PdfRect | undefined {
  return withRoom(pdfium, 4 * 4, (start) => {
    if (!write(start)) return
    const [left, top, right, bottom] = pdfium.memory.HEAPF32.subarray(start >> 2, (start >> 2) + 4)
    return rounded([
      Math.min(left!, right!),
      Math.min(bottom!, top!),
      Math.max(left!, right!),
      Math.max(bottom!, top!),
    ])
  })
}

export const meet = (a: PdfRect, b: PdfRect): boolean =>
  a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3]

export const around = (rects: readonly PdfRect[]): PdfRect =>
  rects.reduce((all, each) => [
    Math.min(all[0], each[0]),
    Math.min(all[1], each[1]),
    Math.max(all[2], each[2]),
    Math.max(all[3], each[3]),
  ])
