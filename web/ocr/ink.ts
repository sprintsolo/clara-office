import type { Size } from './picture'

export interface Ink extends Size {
  pixels: Uint8Array
}

export interface Run {
  from: number
  to: number
}

const ROWS_NEAR_OTHER_LINES = 6
const FEWEST_INKED_PIXELS = 2
const LEAST_INK_IN_ROW = 0.004
const INK_LEVEL = 0.3
const SPECKS = 0.005
const ROWS_BETWEEN_STROKES = 3

export const lengthOf = ({ from, to }: Run) => to - from
export const middleOf = ({ from, to }: Run) => (from + to) / 2

function runsWhere(length: number, isPart: (index: number) => boolean): Run[] {
  const runs: Run[] = []
  for (let index = 0; index < length; index++) {
    if (!isPart(index)) continue
    if (runs.at(-1)?.to === index) runs.at(-1)!.to++
    else runs.push({ from: index, to: index + 1 })
  }
  return runs
}

export function inkIn(planes: Float32Array, drawn: Size, canvas: Size): Ink {
  const plane = canvas.width * canvas.height
  const levels = new Float32Array(drawn.width * drawn.height)
  for (let row = 0; row < drawn.height; row++) {
    for (let column = 0; column < drawn.width; column++) {
      const at = row * canvas.width + column
      levels[row * drawn.width + column] =
        planes[at]! + planes[plane + at]! + planes[2 * plane + at]!
    }
  }
  const inner = levels
    .slice(ROWS_NEAR_OTHER_LINES * drawn.width, -ROWS_NEAR_OTHER_LINES * drawn.width)
    .sort()
  const paper = inner[inner.length >> 1]!
  const specks = Math.floor(inner.length * SPECKS)
  const farthest = Math.max(paper - inner[specks]!, inner.at(-1 - specks)! - paper)
  const pixels = Uint8Array.from(levels, (level) =>
    Math.abs(level - paper) > farthest * INK_LEVEL ? 1 : 0,
  )
  return { ...drawn, pixels }
}

export function columnsWithoutInk({ pixels, width, height }: Ink): Run[] {
  const inked = new Uint8Array(width)
  for (
    let at = ROWS_NEAR_OTHER_LINES * width;
    at < (height - ROWS_NEAR_OTHER_LINES) * width;
    at++
  ) {
    inked[at % width]! += pixels[at]!
  }
  return runsWhere(width, (column) => inked[column]! < FEWEST_INKED_PIXELS)
}

export function rowsWithInk({ pixels, width, height }: Ink, { from, to }: Run): Run | undefined {
  const fewest = Math.max(FEWEST_INKED_PIXELS, (to - from) * LEAST_INK_IN_ROW)
  const isInked = (row: number) => {
    let inked = 0
    for (let column = from; column < to; column++) inked += pixels[row * width + column]!
    return inked >= fewest
  }
  const bands: Run[] = []
  for (const run of runsWhere(height, isInked)) {
    const last = bands.at(-1)
    if (last && run.from - last.to <= ROWS_BETWEEN_STROKES) last.to = run.to
    else bands.push(run)
  }
  const distance = (band: Run) => Math.max(0, band.from - height / 2, height / 2 - band.to)
  return bands.sort((a, b) => distance(a) - distance(b))[0]
}
