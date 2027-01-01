import type { Letter, Reading } from './reading'
import type { Rect } from './rects'

type Piece = { said: string; letter?: Letter }
type Drawn = { said: string; letters: Letter[]; before: string }

const SAME_PLACE = 0.5
/** Programs draw a letter twice, a little beside itself, to make it look bold. */
function isAgain({ said, rect }: Letter, last: Letter): boolean {
  const reach = SAME_PLACE * (rect[2] - rect[0])
  const isNear = (side: 0 | 1) => Math.abs(rect[side] - last.rect[side]) < reach
  return said === last.said && isNear(0) && isNear(1)
}

function drawnBy(pieces: readonly Piece[]): Drawn[] {
  const all: Drawn[] = []
  let before = ''
  for (const { said, letter } of pieces) {
    const last = all.at(-1)
    if (!letter) before += said
    else if (last && isAgain(letter, last.letters[0]!)) last.letters.push(letter)
    else {
      all.push({ said, letters: [letter], before })
      before = ''
    }
  }
  return all
}

type Step = { to: Drawn; room: number; pitch: number }

function stepTo(to: Drawn, from: Drawn): Step {
  const [one, other] = [from, to].map(({ letters }) => letters[0]!.rect) as [Rect, Rect]
  const [left, up] = [other[0] - one[2], other[1] - one[3]]
  const [right, down] = [one[0] - other[2], one[1] - other[3]]
  const middles = [0, 1].map(
    (side) => one[side]! + one[side + 2]! - other[side]! - other[side + 2]!,
  )
  return {
    to,
    room: Math.max(left, right, up, down),
    pitch: Math.max(...middles.map(Math.abs)) / 2,
  }
}

const middleOf = (numbers: readonly number[]) =>
  [...numbers].sort((a, b) => a - b)[(numbers.length - 1) >> 1]!

function mostAlike(steps: readonly Step[]): number[] {
  const [rooms, pitches] = [steps.map(({ room }) => room), steps.map(({ pitch }) => pitch)]
  const unlike = (lengths: readonly number[]) => {
    const usual = middleOf(lengths)
    return middleOf(lengths.map((length) => Math.abs(length - usual))) / usual
  }
  return unlike(pitches) < unlike(rooms) ? pitches : rooms
}

const [WIDE, MUCH_LONGER, FEWEST_STEPS] = [0.04, 1.6, 2]
const isWide = ({ to, room }: Step) => {
  const [, bottom, , top] = to.letters[0]!.rect
  return room > WIDE * (top - bottom)
}

function* insideWordsOf(line: readonly Step[]): Generator<Drawn> {
  let start = 0
  for (let end = 0; end <= line.length; end++) {
    if (end < line.length && isWide(line[end]!)) continue
    const steps = line.slice(start && start + 1, end < line.length ? Math.max(end - 1, 0) : end)
    const lengths = mostAlike(steps)
    const usual = middleOf(lengths)
    if (steps.length >= FEWEST_STEPS)
      for (const [index, { to }] of steps.entries())
        if (lengths[index]! <= MUCH_LONGER * usual) yield to
    start = end + 1
  }
}

function linesOf(drawn: readonly Drawn[]): Step[][] {
  const lines: Step[][] = [[]]
  drawn.forEach((each, index) => {
    if (!index) return
    if (each.before.includes('\n')) lines.push([])
    else lines.at(-1)!.push(stepTo(each, drawn[index - 1]!))
  })
  return lines
}

export function closedUp(pieces: readonly Piece[]): Reading | undefined {
  const drawn = drawnBy(pieces)
  const inside = new Set(linesOf(drawn).flatMap((line) => [...insideWordsOf(line)]))
  const isAsBefore = ({ letters, before }: Drawn, index: number) =>
    letters.length === 1 && !(before && inside.has(drawn[index]!))
  if (drawn.every(isAsBefore)) return undefined
  let text = ''
  const parts = drawn.map((each) => {
    if (!inside.has(each)) text += each.before
    const start = text.length
    text += each.said
    return { start, end: text.length, letters: each.letters }
  })
  return { text, parts }
}
