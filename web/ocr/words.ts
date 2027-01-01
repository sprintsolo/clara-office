import { columnsWithoutInk, lengthOf, middleOf, rowsWithInk, type Run } from './ink'
import type { Size, Strip } from './picture'
import type { Letter, ReadStrip } from './read-lines'

export interface Word {
  text: string
  left: number
  right: number
}

export interface Line {
  strip: Strip
  words: Word[]
  confidence: number
  em: number
  baseline: number
}

interface Gap {
  run: Run
  isSeenAsSpace: boolean
  isInsideNumber: boolean
}

interface Measured {
  strip: Strip
  drawn: Size
  letters: Letter[]
  gaps: Gap[]
  ends: Run
  em: number
  baseline: number
}

const REACHES: readonly [letters: RegExp, above: number, below: number][] = [
  [/[\p{Script=Hangul}\p{Script=Han}]/u, 0.82, 0.09],
  [/[()[\]{}|@$/]/, 0.77, 0.17],
  [/[bdfhklijt]/, 0.75, 0],
  [/[\dA-Z!?%&"']/, 0.72, 0],
  [/[a-z]/, 0.53, 0],
  [/[gjpqy]/, 0.53, 0.2],
  [/[,;]/, 0.13, 0.15],
]
const LEAST_REACH = 0.5
const USUAL_EM = 0.74
const LEAST_EM = 0.3
const ROWS_FILLED_IN_PART = 1

const WIDE_GAP = 0.25
/** The model misses many spaces. */
const SHARE_OF_SPACE = 0.75
const USUAL_SPACE = 0.5
const FEWEST_SPACES_TO_MEASURE = 2

const median = (values: number[]) => values.sort((a, b) => a - b)[values.length >> 1]
const widest = (runs: Run[]) => runs.sort((a, b) => lengthOf(b) - lengthOf(a))[0]

function gapsBetween(letters: Letter[], clean: Run[]): Gap[] {
  const gaps: Gap[] = []
  let isSeenAsSpace = false
  let previous: Letter | undefined
  for (const letter of letters) {
    if (letter.text === ' ') {
      isSeenAsSpace = true
      continue
    }
    if (previous) {
      const { column, text } = previous
      const between = clean.filter(
        (run) => middleOf(run) > column && middleOf(run) <= letter.column,
      )
      const middle = Math.round((column + letter.column) / 2)
      gaps.push({
        run: widest(between) ?? { from: middle, to: middle },
        isSeenAsSpace,
        isInsideNumber: /[\d.,:]/.test(text) && /\d/.test(letter.text),
      })
    }
    previous = letter
    isSeenAsSpace = false
  }
  return gaps
}

function endsOf(letters: Letter[], clean: Run[], width: number, height: number): Run {
  const wide = clean.filter(
    (run) =>
      lengthOf(run) < width &&
      (run.from === 0 || run.to === width || lengthOf(run) > WIDE_GAP * USUAL_EM * height),
  )
  const isBefore = (run: Run) =>
    run.from === 0 || (run.to < width && middleOf(run) < letters[0]!.column)
  const isAfter = (run: Run) =>
    run.to === width || (run.from > 0 && middleOf(run) > letters.at(-1)!.column)
  return { from: wide.findLast(isBefore)?.to ?? 0, to: wide.find(isAfter)?.from ?? width }
}

function sizeOf(text: string, rows: Run | undefined, height: number) {
  const reaches = REACHES.filter(([letters]) => letters.test(text))
  const above = Math.max(...reaches.map(([, reach]) => reach), 0)
  const below = Math.max(...reaches.map(([, , reach]) => reach), 0)
  const reach = above + below
  const em = rows && reach >= LEAST_REACH ? (lengthOf(rows) - ROWS_FILLED_IN_PART) / reach : 0
  if (rows && em >= LEAST_EM * height) return { em, baseline: rows.to - below * em }
  const usual = height * USUAL_EM
  return { em: usual, baseline: height / 2 + 0.3 * usual }
}

function measure({ strip, letters: seen, ink }: ReadStrip): Measured | undefined {
  const letters = seen.filter(({ text }) => text !== ' ')
  if (!letters.length) return undefined
  const clean = columnsWithoutInk(ink)
  const ends = endsOf(letters, clean, ink.width, ink.height)
  const text = letters.map((letter) => letter.text).join('')
  return {
    strip,
    drawn: ink,
    letters,
    gaps: gapsBetween(seen, clean),
    ends,
    ...sizeOf(text, rowsWithInk(ink, ends), ink.height),
  }
}

const seenSpaces = ({ gaps, em }: Measured) =>
  gaps
    .filter((gap) => gap.isSeenAsSpace && !gap.isInsideNumber)
    .map(({ run }) => lengthOf(run) / em)

/** The model reads zeros after Latin letters as the letter o, and a one before digits as an l. */
const withDigits = (word: string) =>
  word
    .replace(/(?<![A-Za-z])[ol](?=[.,:]?\d)/g, (letter) => (letter === 'o' ? '0' : '1'))
    .replace(/(?<![A-Za-z])\d[\d.,:oO]*(?![A-Za-z])/g, (number) => number.replace(/[oO]/g, '0'))

function lineFrom(measured: Measured, usualSpace: number): Line {
  const { strip, drawn, letters, gaps, ends, em, baseline } = measured
  const spaces = seenSpaces(measured)
  const space = spaces.length < FEWEST_SPACES_TO_MEASURE ? usualSpace : median(spaces)!
  const isSpace = ({ run, isSeenAsSpace, isInsideNumber }: Gap) =>
    (isSeenAsSpace && !isInsideNumber) || lengthOf(run) > space * SHARE_OF_SPACE * em

  const across = (strip.bottom - strip.top) / drawn.height
  const along = (column: number) => strip.left + (column * (strip.right - strip.left)) / drawn.width
  const words: Word[] = [{ text: '', left: along(ends.from), right: along(ends.to) }]
  letters.forEach((letter, index) => {
    const gap = gaps[index - 1]
    if (gap && isSpace(gap)) {
      const last = words.at(-1)!
      words.push({ text: '', left: along(gap.run.to), right: last.right })
      last.right = along(gap.run.from)
    }
    words.at(-1)!.text += letter.text
  })
  return {
    strip,
    words: words.map((word) => ({ ...word, text: withDigits(word.text) })),
    confidence: letters.reduce((sum, letter) => sum + letter.confidence, 0) / letters.length,
    em: em * across,
    baseline: strip.top + baseline * across,
  }
}

export function linesFrom(reads: ReadStrip[]): Line[] {
  const measured = reads.map(measure).filter((line) => line !== undefined)
  const usualSpace = median(measured.flatMap(seenSpaces)) ?? USUAL_SPACE
  return measured.map((line) => lineFrom(line, usualSpace))
}
