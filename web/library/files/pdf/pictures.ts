import type { PdfRect } from '../contract'
import type { Picture } from './look'

const VISIBLE_DIFFERENCE_OF_255 = 48
const A_FEW_PIXELS = 20

export function looksOtherwise(
  before: Picture,
  after: Picture,
  areasThatMayDiffer: readonly PdfRect[],
): boolean {
  const { width, height } = before
  if (after.width !== width || after.height !== height) return true
  const isLeftOut = new Uint8Array(width * height)
  for (const area of areasThatMayDiffer) {
    const [left, top, right, bottom] = before.pixelsOf(area)
    const [from, to] = [Math.max(0, Math.floor(left)), Math.min(width, Math.ceil(right))]
    for (let row = Math.max(0, Math.floor(top)); row < Math.min(height, bottom); row++)
      isLeftOut.fill(1, row * width + from, row * width + Math.max(from, to))
  }
  let others = 0
  for (let pixel = 0; pixel < isLeftOut.length; pixel++) {
    if (isLeftOut[pixel]) continue
    const at = pixel * 4
    const differs = [0, 1, 2].some(
      (color) =>
        Math.abs(before.pixelsInBgrx[at + color]! - after.pixelsInBgrx[at + color]!) >
        VISIBLE_DIFFERENCE_OF_255,
    )
    if (differs && ++others > A_FEW_PIXELS) return true
  }
  return false
}
