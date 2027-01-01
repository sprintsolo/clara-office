import type { LettersOfPage } from '../letters-of-page'
import {
  boxesAt,
  INVISIBLE,
  originAt,
  readDrawnLetters,
  readPagesWith,
  signAt,
  type Pdfium,
} from './page-text'
import { hasInk } from './reading'
import { around, meet, type Rect } from './rects'

const NOTHING: LettersOfPage = {
  said: '',
  leftBottomRightTop: new Float32Array(),
  origins: new Float32Array(),
  leftRight: new Float32Array(),
  isInvisible: new Uint8Array(),
}

const FIRST_HALF = /^[\uD800-\uDBFF]$/

type Drawn = {
  said: string
  rect: Rect
  ink: Rect | undefined
  origin: readonly [x: number, y: number]
  isInvisible: boolean
}

function* drawnLettersOf(m: Pdfium, words: number, room: number): Generator<Drawn> {
  const count = m._FPDFText_CountChars(words)
  for (let index = 0; index < count; index++) {
    const isHyphen = m._FPDFText_IsHyphen(words, index) === 1
    const isHalfOfPair = index > 0 && FIRST_HALF.test(signAt(m, words, index - 1).said)
    if (isHalfOfPair) continue
    const sign = signAt(m, words, index).said
    const isPair = FIRST_HALF.test(sign) && index + 1 < count
    const said = isHyphen ? '-' : sign + (isPair ? signAt(m, words, index + 1).said : '')
    const boxes = said.trim() ? boxesAt(m, words, index, room) : undefined
    if (!boxes) continue
    const object = m._FPDFText_GetTextObject(words, index)
    yield {
      said,
      rect: boxes.rect,
      ink: hasInk(boxes) ? boxes.ink : undefined,
      origin: originAt(m, words, index, room),
      isInvisible: m._FPDFTextObj_GetTextRenderMode(object) === INVISIBLE,
    }
  }
}

const heightOf = ([, bottom, , top]: Rect) => top - bottom
const middleOf = (rect: Rect) => (rect[0] + rect[2]) / 2

/** PDFium takes out each letter that the area overlaps, and letters reach over the edges of their neighbours. */
function besideNeighbours(
  { rect, ink, origin }: Drawn,
  neighbours: readonly (Drawn | undefined)[],
): Rect {
  const [, bottom, , top] = rect
  let [left, , right] = ink ? around([rect, ink]) : rect
  for (const neighbour of neighbours) {
    if (!neighbour?.ink || !meet(neighbour.ink, [left, bottom, right, top])) continue
    const isOnAnotherLine =
      Math.abs(neighbour.origin[1] - origin[1]) >
      Math.max(...[neighbour.ink, ink ?? rect].map(heightOf))
    if (isOnAnotherLine) continue
    if (middleOf(neighbour.ink) < middleOf(ink ?? rect)) left = Math.max(left, neighbour.ink[2])
    else right = Math.min(right, neighbour.ink[0])
  }
  const own = ink ?? rect
  const isStillCovered = left < middleOf(own) && right > middleOf(own)
  return isStillCovered ? [left, bottom, right, top] : rect
}

const isDrawnAsOne = ({ rect }: Drawn, other: Drawn) =>
  rect.every((side, index) => side === other.rect[index])

const lettersOn = readDrawnLetters((m, words, room): LettersOfPage => {
  const letters = [...drawnLettersOf(m, words, room)]
  const leftBottomRightTop = new Float32Array(4 * letters.length)
  const nextTo = (index: number, step: 1 | -1) => {
    let at = index + step
    while (letters[at] && isDrawnAsOne(letters[index]!, letters[at]!)) at += step
    return letters[at]
  }
  letters.forEach((letter, index) =>
    leftBottomRightTop.set(
      besideNeighbours(letter, [nextTo(index, -1), nextTo(index, 1)]),
      4 * index,
    ),
  )
  const origins = Float32Array.from(letters.flatMap(({ origin }) => origin))
  const leftRight = Float32Array.from(letters.flatMap(({ rect }) => [rect[0], rect[2]]))
  const isInvisible = Uint8Array.from(letters, (letter) => Number(letter.isInvisible))
  return {
    said: letters.map(({ said }) => said).join(''),
    leftBottomRightTop,
    origins,
    leftRight,
    isInvisible,
  }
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
