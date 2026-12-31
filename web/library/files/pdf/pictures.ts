import type { PdfRect } from '../contract'
import type { Picture } from './look'

/** Of 255. The edge of a line that is drawn again differs by less. */
const VISIBLE = 48
/** Of about a million. */
const A_FEW_PIXELS = 20

/** Whether the page looks another way outside of the areas, which are in points. */
export function looksOtherwise(
  before: Picture,
  after: Picture,
  areas: readonly PdfRect[],
): boolean {
  const { width, height } = before
  if (after.width !== width || after.height !== height) return true
  const isLeftOut = new Uint8Array(width * height)
  for (const area of areas) {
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
      (color) => Math.abs(before.pixels[at + color]! - after.pixels[at + color]!) > VISIBLE,
    )
    if (differs && ++others > A_FEW_PIXELS) return true
  }
  return false
}
