export type Matrix = readonly [number, number, number, number, number, number]
export type Point = readonly [x: number, y: number]
export type Piece = readonly Point[]
export type Subpath = { start: Point; pieces: readonly Piece[]; isClosed: boolean }
export type Box = readonly [left: number, bottom: number, right: number, top: number]
export type Path = readonly Subpath[]

const EDGE = 0.01
const STRAIGHT = 0.01

export const times = (a: Matrix, b: Matrix): Matrix => [
  a[0] * b[0] + a[1] * b[2],
  a[0] * b[1] + a[1] * b[3],
  a[2] * b[0] + a[3] * b[2],
  a[2] * b[1] + a[3] * b[3],
  a[4] * b[0] + a[5] * b[2] + b[4],
  a[4] * b[1] + a[5] * b[3] + b[5],
]
export const moved = ([x, y]: Point, [a, b, c, d, e, f]: Matrix): Point => [
  a * x + c * y + e,
  b * x + d * y + f,
]
export function longestBy([a, b, c, d]: Matrix): number {
  const [sum, area] = [a * a + b * b + c * c + d * d, a * d - b * c]
  return Math.sqrt((sum + Math.sqrt(Math.max(0, sum * sum - 4 * area * area))) / 2)
}

const mix = (a: Point, b: Point, t: number): Point => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
]
const distance = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1])
const startOf = (piece: Piece) => piece[0]!
const endOf = (piece: Piece) => piece.at(-1)!
export const boxOf = (points: readonly Point[]): Box => {
  const [xs, ys] = [points.map(([x]) => x), points.map(([, y]) => y)]
  const least = (values: number[]) => values.reduce((a, b) => Math.min(a, b), Infinity)
  const most = (values: number[]) => values.reduce((a, b) => Math.max(a, b), -Infinity)
  return [least(xs), least(ys), most(xs), most(ys)]
}
export const isInside = ([x, y]: Point, [left, bottom, right, top]: Box) =>
  x > left && x < right && y > bottom && y < top

function levelsAt(piece: Piece, t: number): Piece[] {
  const levels = [piece]
  for (let last = piece; last.length > 1; levels.push(last))
    last = last.slice(1).map((point, index) => mix(last[index]!, point, t))
  return levels
}
const pointAt = (piece: Piece, t: number): Point => levelsAt(piece, t).at(-1)![0]!

const MOST_POINTS = 200
export function* pointsAlong(
  { start, pieces, isClosed }: Subpath,
  matrix: Matrix,
): Generator<Point> {
  const end = pieces.at(-1)?.at(-1) ?? start
  for (const piece of isClosed ? [...pieces, [end, start]] : pieces) {
    const points = piece.map((point) => moved(point, matrix))
    const [left, bottom, right, top] = boxOf(points)
    const count = Math.min(MOST_POINTS, Math.ceil(right - left + top - bottom) + 1)
    for (let index = 0; index <= count; index++) yield pointAt(points, index / count)
  }
}

function between(piece: Piece, from: number, to: number): Piece {
  const head = to < 1 ? levelsAt(piece, to).map((level) => level[0]!) : piece
  if (from <= 0) return head
  const tail = levelsAt(head, from / to).map((level) => level.at(-1)!)
  return tail.reverse()
}

function rootsOf(values: readonly number[]): number[] {
  const at = (t: number) =>
    pointAt(
      values.map((value): Point => [value, 0]),
      t,
    )[0]
  const turns = [0, 1]
  if (values.length === 4) {
    const [p0, p1, p2, p3] = values as [number, number, number, number]
    const [a, b, c] = [p3 - p0 + 3 * (p1 - p2), 2 * (p0 - 2 * p1 + p2), p1 - p0]
    const root = Math.sqrt(Math.max(0, b * b - 4 * a * c))
    const q = -(b + (b < 0 ? -root : root)) / 2
    turns.push(...[q / a, c / q].filter((t) => t > 0 && t < 1))
    turns.sort((x, y) => x - y)
  }
  return turns.slice(1).flatMap((end, index) => {
    let [low, high] = [turns[index]!, end]
    const isLowBelow = at(low) < 0
    if (isLowBelow === at(high) < 0) return []
    for (let step = 0; step < 60; step++) {
      const middle = (low + high) / 2
      if (at(middle) < 0 === isLowBelow) low = middle
      else high = middle
    }
    return [high]
  })
}

type Part = { piece: Piece; isIn: boolean }

function partsOf(piece: Piece, matrix: Matrix, box: Box): Part[] {
  const points = piece.map((point) => moved(point, matrix))
  const [left, bottom, right, top] = boxOf(points)
  if (left >= box[2] || right <= box[0] || bottom >= box[3] || top <= box[1])
    return [{ piece, isIn: false }]
  const crossings = box.flatMap((side, index) => rootsOf(points.map((p) => p[index % 2]! - side)))
  const parts: { from: number; to: number; isIn: boolean }[] = []
  let from = 0
  for (const to of [...crossings.sort((a, b) => a - b), 1]) {
    if (to <= from) continue
    const isIn = isInside(pointAt(points, (from + to) / 2), box)
    const last = parts.at(-1)
    if (last?.isIn === isIn) last.to = to
    else parts.push({ from, to, isIn })
    from = to
  }
  return parts.map((part) => ({ piece: between(piece, part.from, part.to), isIn: part.isIn }))
}

type Run = { pieces: Piece[]; isIn: boolean }

function runsOf(pieces: readonly Piece[], matrix: Matrix, box: Box, isClosed: boolean): Run[] {
  const runs: Run[] = []
  for (const { piece, isIn } of pieces.flatMap((piece) => partsOf(piece, matrix, box))) {
    const last = runs.at(-1)
    if (last?.isIn === isIn) last.pieces.push(piece)
    else runs.push({ pieces: [piece], isIn })
  }
  const last = runs.at(-1)
  if (isClosed && runs.length > 1 && last?.isIn === runs[0]!.isIn) {
    runs.pop()
    runs[0]!.pieces.unshift(...last.pieces)
  }
  return runs
}

function isStraight(pieces: readonly Piece[], matrix: Matrix): boolean {
  const points = pieces.flat().map((point) => moved(point, matrix))
  const [start, end] = [points[0]!, points.at(-1)!]
  const length = distance(start, end)
  return points.every((point) => {
    if (length < STRAIGHT) return distance(point, start) < STRAIGHT
    const along =
      ((point[0] - start[0]) * (end[0] - start[0]) + (point[1] - start[1]) * (end[1] - start[1])) /
      length ** 2
    return distance(point, mix(start, end, Math.min(1, Math.max(0, along)))) < STRAIGHT
  })
}

const closingOf = ({ start, pieces }: Subpath): Piece[] => {
  const end = pieces.length ? endOf(pieces.at(-1)!) : start
  return end[0] === start[0] && end[1] === start[1] ? [] : [[end, start]]
}

const lengthOf = (pieces: readonly Piece[], matrix: Matrix) =>
  distance(moved(startOf(pieces[0]!), matrix), moved(endOf(pieces.at(-1)!), matrix))
const isSameBox = (a: Box, b: Box) =>
  a.every((side, index) => Math.abs(side - b[index]!) < 2 * EDGE)

function boxDrawnBy({ start, pieces }: Subpath, matrix: Matrix): Box | undefined {
  const points = [start, ...pieces.flat()].map((point) => moved(point, matrix))
  const box = boxOf(points)
  const isAtCorner = ([x, y]: Point) =>
    [box[0], box[2]].some((side) => Math.abs(side - x) < EDGE) &&
    [box[1], box[3]].some((side) => Math.abs(side - y) < EDGE)
  return points.every(isAtCorner) ? box : undefined
}

function saysNothing(subpath: Subpath, matrix: Matrix, areas: readonly Box[]): boolean {
  const points = [subpath.start, ...subpath.pieces.flat()]
  if (points.every(([x, y]) => x === 0 && y === 0)) return true
  const box = boxDrawnBy(subpath, matrix)
  return !!box && areas.some((area) => isSameBox(area, box))
}

const withStart = (pieces: readonly Piece[], isClosed: boolean): Subpath => ({
  start: startOf(pieces[0]!),
  pieces,
  isClosed,
})

/** Viewers draw a box on whole dots, and no other shape. */
function outlineWithout(subpath: Subpath, matrix: Matrix, box: Box): Subpath[] {
  if (!subpath.pieces.length) return isInside(moved(subpath.start, matrix), box) ? [] : [subpath]
  const runs = runsOf([...subpath.pieces, ...closingOf(subpath)], matrix, box, true)
  const isBox = !!boxDrawnBy(subpath, matrix)
  const isGone = ({ pieces, isIn }: Run) =>
    isIn && !isStraight(pieces, matrix) && !(isBox && pieces.length === 2)
  if (runs.length === 1) return runs[0]!.isIn ? [] : [subpath]
  if (!runs.some(isGone)) return [subpath]
  const pieces = runs.flatMap((run): Piece[] =>
    isGone(run) ? [[startOf(run.pieces[0]!), endOf(run.pieces.at(-1)!)]] : run.pieces,
  )
  return [withStart(pieces, true)]
}

function lineWithout(subpath: Subpath, matrix: Matrix, box: Box): Subpath[] {
  if (!subpath.pieces.length) return isInside(moved(subpath.start, matrix), box) ? [] : [subpath]
  const isOneLine = subpath.pieces.length === 1 && subpath.pieces[0]!.length === 2
  const isClosed = subpath.isClosed && !isOneLine
  const all = isClosed ? [...subpath.pieces, ...closingOf(subpath)] : subpath.pieces
  const runs = runsOf(all, matrix, box, isClosed)
  if (runs.length === 1) return runs[0]!.isIn ? [] : [subpath]
  const gone = runs.map(({ pieces, isIn }, index) => {
    if (!isIn) return false
    const goesThrough = isClosed || (index > 0 && index < runs.length - 1)
    return !isStraight(pieces, matrix) || !(goesThrough || lengthOf(pieces, matrix) < STRAIGHT)
  })
  if (!gone.includes(true)) return [subpath]

  const first = isClosed ? gone.indexOf(true) : 0
  const lines: Piece[][] = [[]]
  for (const index of runs.map((_, index) => (index + first) % runs.length))
    if (gone[index]) lines.push([])
    else lines.at(-1)!.push(...runs[index]!.pieces)
  return lines.filter((pieces) => pieces.length).map((pieces) => withStart(pieces, false))
}

const MOST_ROUNDS = 40

function withoutAreas(
  path: Path,
  matrix: Matrix,
  areas: readonly Box[],
  edge: number,
  without: (subpath: Subpath, matrix: Matrix, box: Box) => Subpath[],
): Path {
  let left = path
  for (let round = 0; round < MOST_ROUNDS; round++) {
    const before = left
    for (const [x0, y0, x1, y1] of areas) {
      const box: Box = [x0 + edge, y0 + edge, x1 - edge, y1 - edge]
      const next = left.flatMap((subpath) =>
        saysNothing(subpath, matrix, areas) ? [subpath] : without(subpath, matrix, box),
      )
      if (next.length !== left.length || next.some((each, index) => each !== left[index]))
        left = next
    }
    if (left === before) break
  }
  return left
}

export const surfaceOutside = (path: Path, matrix: Matrix, areas: readonly Box[]): Path =>
  withoutAreas(path, matrix, areas, EDGE, outlineWithout)

export const linesOutside = (
  path: Path,
  matrix: Matrix,
  areas: readonly Box[],
  width: number,
): Path => withoutAreas(path, matrix, areas, EDGE + width / 2, lineWithout)
