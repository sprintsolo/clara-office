import { nameOfFont, withRoom, type Pdfium } from '../../pdf/pdfium'
import type { PdfRect, PdfText } from '../contract'
import { around, rectFrom, rounded } from './rects'
import { readAsDrawn } from './spoken'

type Letter = { at: number; rect: PdfRect }
export type Line = PdfText & {
  letters: readonly Letter[]
  continuesTheOneBefore: boolean
}

type Style = Pick<PdfText, 'fontSize' | 'font' | 'color'>
/** With a font size below zero, the letters stand on their heads in their matrix, and upright on the page. */
type Measured = { style: Style; isTurnedByItsSize: boolean }
type Glyph = {
  text: string
  rect: PdfRect
  style: Style
  height: number
  /** Against the clock, where PDFium counts with it. */
  angle: number
  start: number
  end: number
  baseline: number
}

/** In heights of a letter. GenOffice's editor parts the text of a row at the same width. */
const WIDEST_SPACE = 1.2
const SAME_ROW = 0.5
const NEXT_ROW = 3
const NARROWEST_SPACE = 0.15
const SAME_ANGLE = 0.02
/** PDFium gives one of these for the hyphen at the end of a line, and leaves out the end itself. */
const HYPHENS_AT_THE_END = [0x2, 0xfffe]
/** What a letter has below its line and above it, in heights. The file can name far more. */
const [BELOW, ABOVE] = [0.2, 0.8]
const ROOM_FOR_FOUR_NUMBERS = 4 * 8
export const HIGHEST_LETTER = 0x10ffff
const ENDS = ['\r', '\n']

function readerOfStyles(pdfium: Pdfium, text: number, room: number) {
  const { memory } = pdfium
  const byObject = new Map<number, Measured>()
  const same = new Map<string, Style>()
  const scaleOf = (index: number) => {
    if (!pdfium.FPDFText_GetMatrix(text, index, room)) return 1
    const [, , c, d] = memory.HEAPF32.subarray(room >> 2, (room >> 2) + 4)
    return Math.hypot(c!, d!) || 1
  }
  const read = (index: number, object: number): Measured => {
    const size = pdfium.FPDFText_GetFontSize(text, index) * scaleOf(index)
    const font = object && pdfium.FPDFTextObj_GetFont(object)
    const [red, green, blue, alpha] = [room, room + 4, room + 8, room + 12]
    const hasColor = pdfium.FPDFText_GetFillColor(text, index, red, green, blue, alpha)
    const [r, g, b] = memory.HEAPU32.subarray(room >> 2, (room >> 2) + 3)
    const style = {
      fontSize: Math.round(Math.abs(size) * 100) / 100,
      font: font ? nameOfFont(pdfium, font) : '',
      ...(hasColor ? { color: [r!, g!, b!] as const } : {}),
    }
    const key = JSON.stringify(style)
    same.set(key, same.get(key) ?? style)
    return { style: same.get(key)!, isTurnedByItsSize: size < 0 }
  }
  return (index: number): Measured => {
    const object = pdfium.FPDFText_GetTextObject(text, index)
    const measured = byObject.get(object) ?? read(index, object)
    byObject.set(object, measured)
    return measured
  }
}

type Placed = Pick<Glyph, 'start' | 'end' | 'baseline'>

function boxOf({ start, end, baseline }: Placed, height: number, angle: number): PdfRect {
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)]
  const corners = [start, end].flatMap((along) =>
    [baseline - BELOW * height, baseline + ABOVE * height].map((across): PdfRect => {
      const [x, y] = [along * cos - across * sin, along * sin + across * cos]
      return [x, y, x, y]
    }),
  )
  return around(corners)
}

function placedAlong(
  [left, bottom, right, top]: PdfRect,
  angle: number,
  [x, y]: readonly [number, number],
): Placed {
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)]
  const ends = [left, right].flatMap((x) => [bottom, top].map((y) => x * cos + y * sin))
  return {
    start: Math.min(...ends),
    end: Math.max(...ends),
    baseline: y * cos - x * sin,
  }
}

export const unsignedCodeOf = (pdfium: Pdfium, text: number, index: number): number =>
  pdfium.FPDFText_GetUnicode(text, index) >>> 0

function letterAt(pdfium: Pdfium, text: number, index: number): string | undefined {
  const code = unsignedCodeOf(pdfium, text, index)
  if (HYPHENS_AT_THE_END.includes(code)) return '-'
  return code && code <= HIGHEST_LETTER ? String.fromCodePoint(code) : undefined
}

type Drawn = readonly { text: number; index: number }[]
type Place = Omit<Glyph, 'text' | 'style'>

/**
 * PDFium shares the room of the first letters out evenly among those of a text that the file gives
 * in their place.
 */
function drawnLettersOf(
  pdfium: Pdfium,
  spoken: number,
  drawn: number,
  markOf: ReadonlyMap<number, number>,
): (index: number) => Drawn {
  const lettersUnderMarks = (text: number) =>
    Map.groupBy(
      Array.from({ length: pdfium.FPDFText_CountChars(text) }, (_, index) => ({
        ...{ text, index, letter: letterAt(pdfium, text, index) },
        mark: markOf.get(pdfium.FPDFText_GetTextObject(text, index)),
      })).filter(({ letter, mark }) => mark && letter?.trim()),
      ({ mark }) => mark,
    )
  const byMark = lettersUnderMarks(drawn)
  const placesOf = new Map<number, Drawn>()
  for (const [mark, letters] of lettersUnderMarks(spoken)) {
    const all = byMark.get(mark)
    if (!all) continue
    const isSame =
      all.length === letters.length && all.every(({ letter }, at) => letter === letters[at]!.letter)
    letters.forEach(({ index }, at) => placesOf.set(index, isSame ? [all[at]!] : all))
  }
  return (index) => placesOf.get(index) ?? [{ text: spoken, index }]
}

function* glyphsOf(
  pdfium: Pdfium,
  text: number,
  room: number,
  drawnAt: (index: number) => Drawn,
): Generator<Glyph | 'end' | 'space'> {
  const styleOf = readerOfStyles(pdfium, text, room)
  const count = pdfium.FPDFText_CountChars(text)
  let last: { drawn: Drawn; by: Measured; glyph?: Place } | undefined
  for (let index = 0; index < count; index++) {
    const isHyphen = HYPHENS_AT_THE_END.includes(unsignedCodeOf(pdfium, text, index))
    const letter = letterAt(pdfium, text, index)
    if (letter === undefined) continue
    if (ENDS.includes(letter)) {
      yield 'end'
      continue
    }
    if (!letter.trim()) {
      yield 'space'
      continue
    }
    const [drawn, by] = [drawnAt(index), styleOf(index)]
    if (last?.drawn !== drawn || last.by !== by)
      last = { drawn, by, glyph: measureTogether(pdfium, drawn, by, room) }
    if (!last.glyph) continue
    yield { ...last.glyph, text: letter, style: by.style }
    if (isHyphen) yield 'end'
  }
}

function measureTogether(
  pdfium: Pdfium,
  drawn: Drawn,
  measured: Measured,
  room: number,
): Place | undefined {
  const all = drawn.flatMap((each) => measure(pdfium, each, measured, room) ?? [])
  return (
    all[0] && {
      ...all[0],
      rect: around(all.map(({ rect }) => rect)),
      start: Math.min(...all.map(({ start }) => start)),
      end: Math.max(...all.map(({ end }) => end)),
    }
  )
}

function measure(
  pdfium: Pdfium,
  { text, index }: Drawn[number],
  { style, isTurnedByItsSize }: Measured,
  room: number,
): Place | undefined {
  const doubleAt = (index: number) => pdfium.memory.HEAPF64[(room >> 3) + index]!
  const advance = rectFrom(pdfium, (start) => pdfium.FPDFText_GetLooseCharBox(text, index, start))
  if (!advance) return
  const angle = (isTurnedByItsSize ? Math.PI : 0) - pdfium.FPDFText_GetCharAngle(text, index)
  pdfium.FPDFText_GetCharOrigin(text, index, room, room + 8)
  const placed = placedAlong(advance, angle, [doubleAt(0), doubleAt(1)])
  const height = style.fontSize || advance[3] - advance[1]
  pdfium.FPDFText_GetCharBox(text, index, room, room + 8, room + 16, room + 24)
  const ink: PdfRect = [doubleAt(0), doubleAt(2), doubleAt(1), doubleAt(3)]
  return { rect: around([boxOf(placed, height, angle), ink]), height, angle, ...placed }
}

const angleBetween = (a: Glyph, b: Glyph) => Math.abs(Math.sin((a.angle - b.angle) / 2)) * 2

function isOnSameLine(line: readonly Glyph[], next: Glyph): boolean {
  const last = line.at(-1)!
  const height = Math.max(last.height, next.height)
  if (angleBetween(last, next) > SAME_ANGLE) return false
  if (Math.abs(last.baseline - next.baseline) > height * SAME_ROW) return false
  const gap = Math.max(next.start - last.end, last.start - next.end)
  return gap <= height * WIDEST_SPACE
}

/** PDFium also ends a line before and behind raised and lowered letters. */
const isBehind = (last: Glyph, next: Glyph) => next.start > (last.start + last.end) / 2
const isApart = (last: Glyph, next: Glyph) =>
  next.start - last.end > Math.max(last.height, next.height) * NARROWEST_SPACE

function goesOn(before: readonly Glyph[] | undefined, line: readonly Glyph[]): boolean {
  const [last, next] = [before?.at(-1), line[0]!]
  if (!before || !last || angleBetween(last, next) > SAME_ANGLE) return false
  const rows = (last.baseline - next.baseline) / Math.max(last.height, next.height)
  const isBelow = before[0]!.start < line.at(-1)!.end && next.start < last.end
  return isBelow && rows > SAME_ROW && rows < NEXT_ROW
}

function styleOfMost(line: readonly Glyph[]): Style {
  const widths = new Map<Style, number>()
  for (const { style, start, end } of line)
    widths.set(style, (widths.get(style) ?? 0) + end - start)
  return [...widths].reduce((most, each) => (each[1] > most[1] ? each : most))[0]
}

type Row = { glyphs: Glyph[]; text: string; letters: Letter[] }

export function linesOf(pdfium: Pdfium, page: number, index: number): Line[] {
  const rows: Row[] = []
  let row: Row | undefined
  let [hasSpace, hasEnded] = [false, false]
  const text = pdfium.FPDFText_LoadPage(page)
  if (!text) return []
  const markOf = readAsDrawn(pdfium, page)
  const drawn = markOf.size ? pdfium.FPDFText_LoadPage(page) : text
  const drawnAt = drawnLettersOf(pdfium, text, drawn, markOf)
  withRoom(pdfium, ROOM_FOR_FOUR_NUMBERS, (room) => {
    for (const next of glyphsOf(pdfium, text, room, drawnAt)) {
      if (next === 'end') hasEnded = true
      else if (next === 'space') hasSpace = true
      else {
        const last = row?.glyphs.at(-1)
        const goesOn =
          last && isOnSameLine(row!.glyphs, next) && (!hasEnded || isBehind(last, next))
        if (!row || !goesOn) rows.push((row = { glyphs: [], text: '', letters: [] }))
        else if (hasSpace || (hasEnded && isApart(last, next))) row.text += ' '
        hasSpace = hasEnded = false
        row.letters.push({ at: row.text.length, rect: next.rect })
        row.glyphs.push(next)
        row.text += next.text
      }
    }
  })
  if (drawn !== text) pdfium.FPDFText_ClosePage(drawn)
  pdfium.FPDFText_ClosePage(text)
  return rows.map(({ glyphs, text, letters }, number) => ({
    place: { page: index, rect: rounded(around(letters.map(({ rect }) => rect))) },
    text,
    ...styleOfMost(glyphs),
    letters,
    continuesTheOneBefore: goesOn(rows[number - 1]?.glyphs, glyphs),
  }))
}
