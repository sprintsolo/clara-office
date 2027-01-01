import {
  boxOf,
  longestBy,
  type Box,
  type Matrix,
  type Path,
  type Piece,
  type Point,
  type Subpath,
} from './cut'

export type Draft = Subpath & { pieces: Piece[] }

const DRAWS = new Map<string, (from: Point, numbers: readonly number[]) => Piece>([
  ['l', (from, [x, y]) => [from, [x!, y!]]],
  ['c', (from, [a, b, c, d, x, y]) => [from, [a!, b!], [c!, d!], [x!, y!]]],
  ['v', (from, [c, d, x, y]) => [from, from, [c!, d!], [x!, y!]]],
  ['y', (from, [a, b, x, y]) => [from, [a!, b!], [x!, y!], [x!, y!]]],
])
export const OPERANDS_OF = new Map(Object.entries({ m: 2, l: 2, c: 6, v: 4, y: 4, re: 4, h: 0 }))

export function draw(path: Draft[], operator: string, numbers: readonly number[]): void {
  const last = path.at(-1)
  if (operator === 'm') {
    path.push({ start: [numbers[0]!, numbers[1]!], pieces: [], isClosed: false })
  } else if (operator === 're') {
    const [x, y, width, height] = numbers as [number, number, number, number]
    const corners: Point[] = [
      [x, y],
      [x + width, y],
      [x + width, y + height],
      [x, y + height],
    ]
    const pieces = corners.slice(1).map((corner, index): Piece => [corners[index]!, corner])
    path.push({ start: corners[0]!, pieces, isClosed: true })
  } else if (last && operator === 'h') {
    last.isClosed = true
  } else if (last) {
    const open = last.isClosed ? { start: last.start, pieces: [], isClosed: false } : last
    if (open !== last) path.push(open)
    open.pieces.push(DRAWS.get(operator)!(open.pieces.at(-1)?.at(-1) ?? open.start, numbers))
  }
}

const isClockwise = (corners: readonly Point[]) =>
  corners.reduce((sum, [x, y], index) => {
    const [nextX, nextY] = corners[(index + 1) % corners.length]!
    return sum + x * nextY - nextX * y
  }, 0) < 0

/** Viewers draw a box on whole dots when it is written as one. */
function boxIn({ pieces, isClosed }: Subpath): Box | undefined {
  if (!isClosed || !pieces.length || pieces.some((piece) => piece.length !== 2)) return undefined
  const corners = pieces.map((piece) => piece[1]!)
  const box = boxOf(corners)
  const isFlat = box[0] === box[2] || box[1] === box[3]
  const isUpright = corners.every(([x, y], index) => {
    const [nextX, nextY] = corners[(index + 1) % corners.length]!
    return x === nextX || y === nextY
  })
  if (!isFlat && !(isUpright && corners.length === 4)) return undefined
  const [left, bottom, right, top] = box
  return isClockwise(corners)
    ? [left, top, right - left, bottom - top]
    : [left, bottom, right - left, top - bottom]
}

export function written(path: Path, matrix: Matrix): string {
  const digits = Math.min(12, Math.max(0, 5 + Math.ceil(Math.log10(longestBy(matrix) || 1))))
  const rounded = (point: Point) =>
    point.map((value) => Number(value.toFixed(digits))) as unknown as Point
  const numbers = (values: readonly number[]) =>
    values.map((value) => value.toFixed(digits).replace(/(?:\.0*|(\.\d*[1-9])0*)$/, '$1')).join(' ')
  const points = (piece: Piece) => numbers(piece.flat())
  return path
    .map(({ start, pieces, isClosed }) => ({
      start: rounded(start),
      pieces: pieces.map((piece) => piece.map(rounded)),
      isClosed,
    }))
    .filter(({ pieces, isClosed }) => pieces.length || isClosed)
    .flatMap((subpath) => {
      const { start, pieces, isClosed } = subpath
      const box = boxIn(subpath)
      if (box) return [`${numbers(box)} re`]
      return [
        `${points([start])} m`,
        ...pieces.map((piece) => `${points(piece.slice(1))} ${piece.length === 2 ? 'l' : 'c'}`),
        ...(isClosed ? ['h'] : []),
      ]
    })
    .join('\n')
}
