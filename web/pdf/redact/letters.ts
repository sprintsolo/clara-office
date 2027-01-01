import type { LettersOfPage } from '../letters-of-page'
import { INVISIBLE, readLetters, readPagesWith, type Pdfium } from './page-text'
import { hasInk } from './reading'
import { around, meet, type Rect } from './rects'

const DOUBLE = 8
const [HIGHEST_LETTER, NO_LETTER] = [0x10ffff, 0xfffd]
const NOTHING: LettersOfPage = { said: '', boxes: new Float32Array(), unseen: new Uint8Array() }

type Drawn = { said: string; rect: Rect; ink: Rect | undefined; isUnseen: boolean }

function* drawnLettersOf(m: Pdfium, words: number, room: number): Generator<Drawn> {
  const sides = [room, room + DOUBLE, room + 2 * DOUBLE, room + 3 * DOUBLE] as const
  const count = m._FPDFText_CountChars(words)
  for (let index = 0; index < count; index++) {
    const code = m._FPDFText_GetUnicode(words, index) >>> 0
    const isHyphen = m._FPDFText_IsHyphen(words, index) === 1
    const isLetter = code > 0 && code <= HIGHEST_LETTER && (code & 0xfffe) !== 0xfffe
    const said = isHyphen ? '-' : String.fromCodePoint(isLetter ? code : NO_LETTER)
    if (!said.trim() || !m._FPDFText_GetLooseCharBox(words, index, room)) continue
    const [left, top, right, bottom] = m.HEAPF32.subarray(room >> 2, (room >> 2) + 4)
    const rect = [left!, bottom!, right!, top!] as const
    m._FPDFText_GetCharBox(words, index, ...sides)
    const [inkLeft, inkRight, inkBottom, inkTop] = sides.map((side) => m.HEAPF64[side / DOUBLE]!)
    const ink = [inkLeft!, inkBottom!, inkRight!, inkTop!] as const
    const mode = m._FPDFTextObj_GetTextRenderMode(m._FPDFText_GetTextObject(words, index))
    const isUnseen = mode === INVISIBLE
    yield { said, rect, ink: hasInk({ rect, ink }) ? ink : undefined, isUnseen }
  }
}

const middleOf = (rect: Rect) => (rect[0] + rect[2]) / 2

/** A redaction takes out each letter that the area touches, and letters reach over the edges of their neighbours. */
function besideNeighbours({ rect, ink }: Drawn, neighbours: readonly (Drawn | undefined)[]): Rect {
  const [, bottom, , top] = rect
  let [left, , right] = ink ? around([rect, ink]) : rect
  for (const neighbour of neighbours) {
    if (!neighbour?.ink || !meet(neighbour.ink, [left, bottom, right, top])) continue
    if (middleOf(neighbour.ink) < middleOf(ink ?? rect)) left = Math.max(left, neighbour.ink[2])
    else right = Math.min(right, neighbour.ink[0])
  }
  const own = ink ?? rect
  const isStillCovered = left < middleOf(own) && right > middleOf(own)
  return isStillCovered ? [left, bottom, right, top] : rect
}

const isDrawnAsOne = ({ rect }: Drawn, other: Drawn) =>
  rect.every((side, index) => side === other.rect[index])

const lettersOn = readLetters((m, words, room): LettersOfPage => {
  const letters = [...drawnLettersOf(m, words, room)]
  const boxes = new Float32Array(4 * letters.length)
  const nextTo = (index: number, step: 1 | -1) => {
    let at = index + step
    while (letters[at] && isDrawnAsOne(letters[index]!, letters[at]!)) at += step
    return letters[at]
  }
  letters.forEach((letter, index) =>
    boxes.set(besideNeighbours(letter, [nextTo(index, -1), nextTo(index, 1)]), 4 * index),
  )
  const unseen = Uint8Array.from(letters, ({ isUnseen }) => Number(isUnseen))
  return { said: letters.map(({ said }) => said).join(''), boxes, unseen }
})

export async function lettersOfPages(
  bytes: Uint8Array,
  from: number,
  to: number,
): Promise<LettersOfPage[]> {
  const isWanted = (page: number) => page >= from && page < to
  const pages = await readPagesWith(bytes, lettersOn, isWanted, NOTHING)
  return pages.slice(from, to).map((page) => page ?? NOTHING)
}
