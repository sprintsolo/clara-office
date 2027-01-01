import type { LettersOfPage } from '../letters-of-page'
import {
  boxesAt,
  INVISIBLE,
  readDrawnLetters,
  readPagesWith,
  signAt,
  type Pdfium,
} from './page-text'
import { hasInk } from './reading'
import { around, hasMiddleOf, meet, type Rect } from './rects'

const PICTURE = 3
const NOTHING: LettersOfPage = {
  said: '',
  leftBottomRightTop: new Float32Array(),
  isOnScan: new Uint8Array(),
}

function picturesOver(m: Pdfium, page: number, room: number) {
  const orderOf = new Map<number, number>()
  const pictures: { order: number; rect: Rect }[] = []
  const sides = [room, room + 4, room + 8, room + 12] as const
  for (let order = 0; order < m._FPDFPage_CountObjects(page); order++) {
    const object = m._FPDFPage_GetObject(page, order)
    orderOf.set(object, order)
    if (m._FPDFPageObj_GetType(object) !== PICTURE) continue
    if (!m._FPDFPageObj_GetBounds(object, ...sides)) continue
    const [left, bottom, right, top] = m.HEAPF32.subarray(room >> 2, (room >> 2) + 4)
    pictures.push({ order, rect: [left!, bottom!, right!, top!] })
  }
  return (object: number, letter: Rect) =>
    pictures.some(({ order, rect }) => order > orderOf.get(object)! && hasMiddleOf(rect, letter))
}

type Drawn = { said: string; rect: Rect; ink: Rect | undefined; isOnScan: boolean }

function* drawnLettersOf(m: Pdfium, page: number, words: number, room: number): Generator<Drawn> {
  const isUnderPicture = picturesOver(m, page, room)
  const count = m._FPDFText_CountChars(words)
  for (let index = 0; index < count; index++) {
    const isHyphen = m._FPDFText_IsHyphen(words, index) === 1
    const said = isHyphen ? '-' : signAt(m, words, index).said
    const boxes = said.trim() ? boxesAt(m, words, index, room) : undefined
    if (!boxes) continue
    const object = m._FPDFText_GetTextObject(words, index)
    const isInvisible = m._FPDFTextObj_GetTextRenderMode(object) === INVISIBLE
    yield {
      said,
      rect: boxes.rect,
      ink: hasInk(boxes) ? boxes.ink : undefined,
      isOnScan: isInvisible || isUnderPicture(object, boxes.rect),
    }
  }
}

const middleOf = (rect: Rect) => (rect[0] + rect[2]) / 2

/** PDFium takes out each letter that the area overlaps, and letters reach over the edges of their neighbours. */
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

const lettersOn = readDrawnLetters((m, page, words, room): LettersOfPage => {
  const letters = [...drawnLettersOf(m, page, words, room)]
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
  const isOnScan = Uint8Array.from(letters, (letter) => Number(letter.isOnScan))
  return { said: letters.map(({ said }) => said).join(''), leftBottomRightTop, isOnScan }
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
