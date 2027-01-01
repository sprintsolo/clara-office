import type { PdfRect } from '../contract'
import type { Picture } from './look'

const VISIBLE_DIFFERENCE_OF_255 = 48
const A_FEW_PIXELS = 20

export function isOfOneColor({ width, height, pixelsInBgrx, pixelsOf }: Picture, area: PdfRect) {
  const [left, top, right, bottom] = pixelsOf(area).map(Math.round) as unknown as PdfRect
  const pixels = new Uint32Array(pixelsInBgrx.buffer, pixelsInBgrx.byteOffset, width * height)
  const [from, to] = [Math.max(0, left), Math.min(width, right)]
  const first = Math.max(0, top) * width + from
  for (let row = Math.max(0, top); row < Math.min(height, bottom); row++)
    for (let at = row * width + from; at < row * width + to; at++)
      if (pixels[at] !== pixels[first]) return false
  return true
}

const [LEFT_OUT, SOFT_EDGES] = [1, 2]
const COLORS = [0, 1, 2]

const differsIn = (one: Uint8Array, other: Uint8Array, at: number) =>
  Math.abs(one[at]! - other[at]!) > VISIBLE_DIFFERENCE_OF_255

function isNearIn({ pixelsInBgrx: others, width }: Picture, value: number, at: number): boolean {
  let [lowest, highest] = [others[at]!, others[at]!]
  for (const row of [-width, 0, width])
    for (const column of [-1, 0, 1]) {
      const near = others[at + (row + column) * 4] ?? others[at]!
      lowest = Math.min(lowest, near)
      highest = Math.max(highest, near)
    }
  return value >= lowest - VISIBLE_DIFFERENCE_OF_255 && value <= highest + VISIBLE_DIFFERENCE_OF_255
}

export function looksOtherwise(
  before: Picture,
  after: Picture,
  areasThatMayDiffer: readonly PdfRect[],
  areasWithSoftEdges: readonly PdfRect[] = [],
): boolean {
  const { width, height } = before
  if (after.width !== width || after.height !== height) return true
  const kinds = new Uint8Array(width * height)
  const mark = (areas: readonly PdfRect[], kind: number) => {
    for (const area of areas) {
      const [left, top, right, bottom] = before.pixelsOf(area)
      const [from, to] = [Math.max(0, Math.floor(left)), Math.min(width, Math.ceil(right))]
      for (let row = Math.max(0, Math.floor(top)); row < Math.min(height, bottom); row++)
        kinds.fill(kind, row * width + from, row * width + Math.max(from, to))
    }
  }
  mark(areasWithSoftEdges, SOFT_EDGES)
  mark(areasThatMayDiffer, LEFT_OUT)
  const [was, is] = [before.pixelsInBgrx, after.pixelsInBgrx]
  let others = 0
  for (let pixel = 0; pixel < kinds.length; pixel++) {
    if (kinds[pixel] === LEFT_OUT) continue
    const differs = COLORS.some((color) => {
      const at = pixel * 4 + color
      if (!differsIn(was, is, at)) return false
      if (kinds[pixel] !== SOFT_EDGES) return true
      return !isNearIn(after, was[at]!, at) || !isNearIn(before, is[at]!, at)
    })
    if (differs && ++others > A_FEW_PIXELS) return true
  }
  return false
}
