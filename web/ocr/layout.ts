import type { OcrChar, OcrLine } from '../../packages/pdf2docx/src/ocr'
import type { FoundLines } from './find-lines'
import type { Size } from './picture'
import type { Line } from './words'

/**
 * `seen`: boxes lie on the ink, also on a tilted page. `levelled`: boxes as if the page had been
 * scanned straight, where the lines of one row share one height and one middle.
 */
export type Placement = 'seen' | 'levelled'

/** A line on the straightened page, in pixels with y down. */
interface Block {
  line: Line
  left: number
  right: number
  baseline: number
  em: number
}

type Row = Block[]
type Box = OcrLine['box']

/** The edges of a box above and below the baseline, in ems. */
interface Reach {
  above: number
  below: number
}

const LETTERS_WITH_MARGIN: Reach = { above: 0.9, below: 0.21 }
/** The converter to Word takes the size and the baseline of the letters from boxes of these forms. */
const KOREAN_FOR_CONVERTER: Reach = { above: 0.81, below: 0.301 }
const LATIN_FOR_CONVERTER: Reach = { above: 0.9495, below: 0.4394 }
const SEPARATOR: OcrChar = { text: ' ', box: { x0: 0, y0: 1, x1: 0, y1: 1 } }

const SAME_SIZE = 0.06
const FEWEST_LINES_IN_COLUMN = 4
const PROSE_WIDTH_IN_EMS = 9

const median = (values: number[]) => values.sort((a, b) => a - b)[values.length >> 1]!
const share = (value: number) => Math.min(1, Math.max(0, value))
const textOf = ({ words }: Line) => words.map(({ text }) => text).join(' ')

function isMostlyKorean({ line }: Block): boolean {
  const letters = line.words.map(({ text }) => text).join('')
  const korean = letters.match(/[\p{Script=Hangul}\p{Script=Han}]/gu)?.length ?? 0
  return korean * 2 >= letters.length
}

/** Where a point of the strip is on the page, or on the page turned back by the tilt. */
function pointOnPage({ strip }: Line, along: number, across: number, tilt: number, page: Size) {
  const x = strip.x + along * Math.cos(strip.angle) - across * Math.sin(strip.angle)
  const y = strip.y + along * Math.sin(strip.angle) + across * Math.cos(strip.angle)
  const right = x - page.width / 2
  const down = y - page.height / 2
  return {
    x: page.width / 2 + right * Math.cos(tilt) + down * Math.sin(tilt),
    y: page.height / 2 - right * Math.sin(tilt) + down * Math.cos(tilt),
  }
}

function levelled(line: Line, tilt: number, page: Size): Block {
  const left = line.words[0]!.left
  const right = line.words.at(-1)!.right
  const middle = pointOnPage(line, (left + right) / 2, line.baseline, tilt, page)
  const half = (right - left) / 2
  return {
    line,
    left: middle.x - half,
    right: middle.x + half,
    baseline: middle.y,
    em: line.em,
  }
}

/** Lines of nearly the same size have the same size. */
function evenSizes(blocks: Block[]): Block[] {
  const near = (em: number) =>
    blocks.map((block) => block.em).filter((other) => Math.abs(other / em - 1) < SAME_SIZE)
  return blocks.map((block) => ({ ...block, em: median(near(block.em)) }))
}

function rowsOf(blocks: Block[]): Row[] {
  const rows: Row[] = []
  for (const block of blocks.toSorted((a, b) => a.baseline - b.baseline)) {
    const first = rows.at(-1)?.[0]
    const isBeside =
      first && Math.abs(block.baseline - first.baseline) < 0.5 * Math.min(block.em, first.em)
    if (isBeside) rows.at(-1)!.push(block)
    else rows.push([block])
  }
  return rows.map((row) => row.sort((a, b) => a.left - b.left))
}

const isProse = (blocks: Block[]) =>
  blocks.length >= FEWEST_LINES_IN_COLUMN &&
  median(blocks.map(({ left, right, em }) => (right - left) / em)) > PROSE_WIDTH_IN_EMS

interface Columns {
  from: number
  to: number
  left: Block[]
  right: Block[]
}

/** The longest run of rows with prose on both sides of the vertical line at x. */
function columnsAt(x: number, rows: Row[]): Columns | undefined {
  const isCut = (row: Row) => row.some((block) => block.left < x && block.right > x)
  const runs: Columns[] = []
  for (let from = 0; from < rows.length; from++) {
    let to = from
    while (to < rows.length && !isCut(rows[to]!)) to++
    const blocks = rows.slice(from, to).flat()
    const left = blocks.filter((block) => block.right <= x)
    const right = blocks.filter((block) => block.left >= x)
    if (isProse(left) && isProse(right)) runs.push({ from, to, left, right })
    from = to
  }
  return runs.sort((a, b) => b.to - b.from - (a.to - a.from))[0]
}

/** Columns of prose one after the other, everything else row by row. */
function inReadingOrder(blocks: Block[]): Row[] {
  const rows = rowsOf(blocks)
  const gutters = rows.flatMap((row) =>
    row.slice(1).map((block, index) => (row[index]!.right + block.left) / 2),
  )
  const [columns] = gutters
    .map((x) => columnsAt(x, rows))
    .filter((found) => found !== undefined)
    .sort((a, b) => b.to - b.from - (a.to - a.from))
  if (!columns) return rows
  return [
    rows.slice(0, columns.from).flat(),
    columns.left,
    columns.right,
    rows.slice(columns.to).flat(),
  ].flatMap(inReadingOrder)
}

const around = (boxes: Box[]): Box => ({
  x0: Math.min(...boxes.map((box) => box.x0)),
  y0: Math.min(...boxes.map((box) => box.y0)),
  x1: Math.max(...boxes.map((box) => box.x1)),
  y1: Math.max(...boxes.map((box) => box.y1)),
})

function withBoxes(line: Line, boxes: Box[]): OcrLine {
  const chars = line.words.flatMap(({ text }, index) => [
    ...(index ? [SEPARATOR] : []),
    ...[...text].map((character) => ({ text: character, box: boxes[index]! })),
  ])
  return { text: textOf(line), confidence: line.confidence, box: around(boxes), chars }
}

function onPage(left: number, right: number, top: number, bottom: number, page: Size): Box {
  return {
    x0: share(left / page.width),
    y0: share(1 - bottom / page.height),
    x1: share(right / page.width),
    y1: share(1 - top / page.height),
  }
}

function seenLine({ line, em }: Block, page: Size): OcrLine {
  const { above, below } = LETTERS_WITH_MARGIN
  const middle = line.baseline + ((below - above) / 2) * em
  const halfHeight = ((above + below) / 2) * em
  const boxes = line.words.map(({ left, right }) => {
    const { x, y } = pointOnPage(line, (left + right) / 2, middle, 0, page)
    const halfWidth = (right - left) / 2
    return onPage(x - halfWidth, x + halfWidth, y - halfHeight, y + halfHeight, page)
  })
  return withBoxes(line, boxes)
}

function levelledRow(row: Row, page: Size): OcrLine[] {
  const { above, below } = row.some(isMostlyKorean) ? KOREAN_FOR_CONVERTER : LATIN_FOR_CONVERTER
  const em = median(row.map((block) => block.em))
  const baseline = median(row.map((block) => block.baseline))
  return row.map(({ line, left }) => {
    const start = left - line.words[0]!.left
    const boxes = line.words.map((word) =>
      onPage(
        start + word.left,
        start + word.right,
        baseline - above * em,
        baseline + below * em,
        page,
      ),
    )
    return withBoxes(line, boxes)
  })
}

export function placeLines(
  lines: Line[],
  tilt: FoundLines['tilt'],
  placement: Placement,
  page: Size,
): OcrLine[] {
  const blocks = evenSizes(lines.map((line) => levelled(line, tilt, page)))
  return inReadingOrder(blocks).flatMap((row) =>
    placement === 'seen' ? row.map((block) => seenLine(block, page)) : levelledRow(row, page),
  )
}
