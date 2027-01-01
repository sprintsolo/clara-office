import { around, hasMiddleOf, meet, type Rect } from './rects'
import type { Gone, Range } from './text-ranges'

export type Letter = {
  said: string
  rect: Rect
  ink: Rect
  isReadable: boolean
  isOver?: boolean
  /** Of visible letters that stand straight: the side on which the next line is. */
  nextLineOn?: 0 | 1 | undefined
}
type Part = Range & { letters: readonly Letter[]; isSpoken?: boolean }
export type Reading = { text: string; parts: readonly Part[] }

export type PageText = { letters: readonly Letter[]; readings: readonly Reading[] }

export function rectsOf({ text, parts }: Reading, range: Range): Rect[] {
  const lines: Rect[][] = []
  let done = range.start
  for (const { start, end, letters } of parts) {
    if (end <= range.start || start >= range.end) continue
    if (!lines.length || text.slice(done, start).includes('\n')) lines.push([])
    lines.at(-1)!.push(...letters.map(({ rect }) => rect))
    done = start
  }
  return lines.map(around)
}

const reachOf = ({ rect: [, bottom, , top] }: Letter) =>
  Math.min(CELL / 2, Math.max(0.5, 0.03 * (top - bottom)))
const CELL = 4
const cellOf = (left: number, bottom: number) =>
  `${Math.floor(left / CELL)} ${Math.floor(bottom / CELL)}`

export function placesOf(letters: readonly Letter[]): (letter: Letter) => boolean {
  const byCell = new Map<string, Letter[]>()
  for (const letter of letters) {
    const cell = cellOf(letter.rect[0], letter.rect[1])
    const known = byCell.get(cell)
    if (known) known.push(letter)
    else byCell.set(cell, [letter])
  }
  return (letter) => {
    const [left, bottom] = letter.rect
    const reach = reachOf(letter)
    const isSame = ({ said, rect }: Letter) =>
      said === letter.said &&
      Math.abs(rect[0] - left) <= reach &&
      Math.abs(rect[1] - bottom) <= reach
    return [left - reach, left + reach].some((x) =>
      [bottom - reach, bottom + reach].some((y) => byCell.get(cellOf(x, y))?.some(isSame)),
    )
  }
}

function without(reading: Reading, says: (part: Part) => boolean): Reading {
  const left = reading.parts.filter(says)
  if (left.length === reading.parts.length) return reading
  let text = ''
  for (const { start, end } of reading.parts.filter((part) => !says(part)))
    text = (text + reading.text.slice(text.length, start)).padEnd(end, '\n')
  return { text: text + reading.text.slice(text.length), parts: left }
}

/** PDFium makes a letter of which it does not know the shape as high as a thousandth of its font. */
const FLAT = 0.005
export function hasInk({ ink, rect }: Letter): boolean {
  const flat = FLAT * Math.max(rect[2] - rect[0], rect[3] - rect[1])
  return ink[2] - ink[0] > flat && ink[3] - ink[1] > flat
}

const TOUCHES = 0.1
export function isSeenIn(letter: Letter, area: Rect): boolean {
  if (!hasInk(letter)) return hasMiddleOf(area, letter.rect)
  const [left, bottom, right, top] = letter.ink
  return meet(area, [left + TOUCHES, bottom + TOUCHES, right - TOUCHES, top - TOUCHES])
}

const [MOST_GRAZED, ROOM] = [0.25, 0.05]
/** Lines stand so close that an area around one of them also touches letters of the next. */
export function withoutNextLines(area: Rect, letters: readonly Letter[]): Rect {
  const seen = letters.filter((letter) => !letter.isOver && isSeenIn(letter, area))
  const side = seen[0]?.nextLineOn
  if (side === undefined || seen.some(({ nextLineOn }) => nextLineOn !== side)) return area
  const [from, to] = [area[side], area[side + 2]!]
  const middleOf = ({ rect }: Letter) => (rect[side] + rect[side + 2]!) / 2
  const inside = seen.filter((letter) => middleOf(letter) > from && middleOf(letter) < to)
  if (!inside.length) return area
  const isGrazed = ({ rect, ink }: Letter) =>
    Math.min(to, ink[side + 2]!) - Math.max(from, ink[side]) <
    MOST_GRAZED * (rect[side + 2]! - rect[side])
  const beside = seen.filter((letter) => !inside.includes(letter) && isGrazed(letter))
  const below = beside.filter((letter) => middleOf(letter) <= from)
  const above = beside.filter((letter) => middleOf(letter) >= to)
  const start = Math.max(from, ...below.map(({ ink }) => ink[side + 2]! + ROOM))
  const end = Math.min(to, ...above.map(({ ink }) => ink[side] - ROOM))
  const trimmed = [...area] as [number, number, number, number]
  if (inside.every(({ ink }) => ink[side] >= start)) trimmed[side] = start
  if (inside.every(({ ink }) => ink[side + 2]! <= end)) trimmed[side + 2] = end
  return trimmed
}

export type Difference = {
  removed: ReadonlySet<Letter>
  gone: Gone[]
  unread: Letter[]
  left: PageText
}

const [ROOM_OF_CELLS, ROOM_OF_LINES, OTHER_SIZE] = [1, 0.6, 1.15]
function areApart(one: Letter, other: Letter, isNextLine: boolean): boolean {
  const [[, bottom, right, top], [left, nextBottom, , nextTop]] = [one.rect, other.rect]
  const [height, nextHeight] = [top - bottom, nextTop - nextBottom]
  if (Math.max(height, nextHeight) > OTHER_SIZE * Math.min(height, nextHeight)) return true
  if (!isNextLine) return left - right > ROOM_OF_CELLS * height
  return bottom - nextTop > ROOM_OF_LINES * height || nextBottom > top
}

const isAlone = ({ text, parts }: Reading, index: number): boolean => {
  const [last, { start, end }, next] = [parts[index - 1], parts[index]!, parts[index + 1]]
  const isApart = (beside: Part | undefined, from: number, to: number) => {
    const gap = text.slice(from, to)
    if (!beside || gap.includes('\n')) return true
    return /\s/.test(gap) && beside.letters.every(({ isReadable }) => isReadable)
  }
  return isApart(last, last?.end ?? 0, start) && isApart(next, end, next?.start ?? end)
}

function goneFrom(
  { text, parts }: Reading,
  removed: ReadonlySet<Letter>,
  areas: readonly Rect[],
): Gone {
  const [runs, own]: [Range[], Range[]] = [[], []]
  let last: { letter: Letter; end: number; area: Rect | undefined } | undefined
  for (const { start, end, letters } of parts) {
    if (!letters.every((letter) => removed.has(letter))) {
      last = undefined
      continue
    }
    const [first, letter] = [letters[0]!, letters.at(-1)!]
    const area = areas.find((each) => isSeenIn(first, each))
    if (last) runs.at(-1)!.end = end
    else runs.push({ start, end })
    const isNextLine = !!last && text.slice(last.end, start).includes('\n')
    const isOfOther = last?.area && area && last.area !== area
    if (last && !isOfOther && !areApart(last.letter, first, isNextLine)) own.at(-1)!.end = end
    else own.push({ start, end })
    last = { letter, end, area: area ?? last?.area }
  }
  return { text, runs, parts: own }
}

export function compare(before: PageText, after: PageText, areas: readonly Rect[]): Difference {
  if (!before.letters.length) return { removed: new Set(), gone: [], unread: [], left: after }
  const stands = placesOf(after.letters)
  const removed = new Set(before.letters.filter((letter) => !stands(letter)))
  const unread = new Set([...removed].filter(({ isReadable }) => !isReadable))
  for (const reading of before.readings)
    reading.parts.forEach(({ letters, isSpoken }, index) => {
      const isTold =
        isSpoken && letters.length > 1 && letters.every((letter) => removed.has(letter))
      if (isTold || isAlone(reading, index)) for (const letter of letters) unread.delete(letter)
    })
  const gone = before.readings.map((reading) => goneFrom(reading, removed, areas))
  const cut = before.readings
    .flatMap(({ parts }) => parts)
    .filter(({ isSpoken, letters }) => isSpoken && letters.some((letter) => removed.has(letter)))
  const isOfCut = placesOf(cut.flatMap(({ letters }) => letters))
  const says = ({ isSpoken, letters }: Part) => !isSpoken || !letters.some(isOfCut)
  const readings = after.readings.map((reading) => without(reading, says))
  return {
    removed,
    gone: gone.filter(({ runs }) => runs.length),
    unread: [...unread],
    left: { ...after, readings },
  }
}
