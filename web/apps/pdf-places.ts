import type { PDFDocumentProxy } from 'pdfjs-dist'
import type { IndexedItem, PageEntry } from '../../apps/pdf/src/renderer/search'
import { FROM_THE_RIGHT, type LettersOfPage } from '../pdf/letters-of-page'
import { around, type Rect } from '../pdf/redact/rects'
import { ipcRenderer } from '../runtime/electron-renderer'
import { LETTERS_OF_PAGES } from '../runtime/pdf-channels'

const PAGES_PER_TURN_OF_THE_WORKER = 100

export async function readLettersOf({ numPages }: PDFDocumentProxy): Promise<LettersOfPage[]> {
  const pages: LettersOfPage[] = []
  while (pages.length < numPages) {
    const end = Math.min(numPages, pages.length + PAGES_PER_TURN_OF_THE_WORKER)
    const part = (await ipcRenderer.invoke(LETTERS_OF_PAGES, pages.length, end)) as LettersOfPage[]
    if (part.length < end - pages.length) throw new Error('the document has changed meanwhile')
    pages.push(...part)
  }
  return pages
}

const keyOf = (said: string) =>
  said
    .normalize('NFKD')
    .replace(/[\s\p{Cc}]/gu, '')
    .replace(/[\u00ad\u2010]/g, '-')

type Keyed = { key: string; letterAt: number[] }
const keyed = new WeakMap<LettersOfPage, Keyed>()
function keyedLettersOf(letters: LettersOfPage): Keyed {
  const known = keyed.get(letters)
  if (known) return known
  const letterAt: number[] = []
  let key = ''
  ;[...letters.said].forEach((said, index) => {
    const part = keyOf(said)
    for (let count = 0; count < part.length; count++) letterAt.push(index)
    key += part
  })
  const made = { key, letterAt }
  keyed.set(letters, made)
  return made
}

const boxOf = ({ leftBottomRightTop }: LettersOfPage, letter: number): Rect => {
  const [left, bottom, right, top] = leftBottomRightTop.subarray(4 * letter, 4 * letter + 4)
  return [left!, bottom!, right!, top!]
}

type Point = readonly [x: number, y: number]
const originOf = ({ origins }: LettersOfPage, letter: number): Point => [
  origins[2 * letter]!,
  origins[2 * letter + 1]!,
]
const distance = ([x, y]: Point, [otherX, otherY]: Point) => Math.hypot(x - otherX, y - otherY)

function nearest(
  { key, letterAt }: Keyed,
  wanted: string,
  reach: number,
  awayOf: (letters: readonly number[]) => number,
): number[] | undefined {
  let found: number[] | undefined
  let least = reach
  for (let at = key.indexOf(wanted); at >= 0; at = key.indexOf(wanted, at + 1)) {
    const some = letterAt.slice(at, at + wanted.length)
    const away = awayOf(some)
    if (away >= least) continue
    found = some
    least = away
  }
  return found
}

function areasWithoutOtherLetters(letters: LettersOfPage, chosen: readonly Placed[]): Rect[] {
  const isChosen = new Set(chosen.map(({ letter }) => letter))
  const all = letters.leftBottomRightTop
  const holdsAnother = ([left, bottom, right, top]: Rect) => {
    for (let at = 0; at < all.length; at += 4) {
      const x = (all[at]! + all[at + 2]!) / 2
      const y = (all[at + 1]! + all[at + 3]!) / 2
      if (x > left && x < right && y > bottom && y < top && !isChosen.has(at / 4)) return true
    }
    return false
  }
  const areas: Rect[] = []
  for (const { box } of chosen) {
    const last = areas.at(-1)
    const together = last && around([last, box])
    if (together && !holdsAnother(together)) areas[areas.length - 1] = together
    else areas.push(box)
  }
  return areas
}

type TextRange = readonly [start: number, end: number]

export const isIn = ({ start, end }: IndexedItem, range: TextRange) =>
  end > range[0] && start < range[1]

const [UNDER_THE_LINE, OVER_THE_LINE] = [0.25, 1.05]
function withinLine(box: Rect, { y, h, rot }: IndexedItem): Rect {
  if (rot) return box
  const [left, bottom, right, top] = box
  const isUpright = top - y >= y - bottom
  const lowest = y - h * (isUpright ? UNDER_THE_LINE : OVER_THE_LINE)
  const highest = y + h * (isUpright ? OVER_THE_LINE : UNDER_THE_LINE)
  const [low, high] = [Math.max(bottom, lowest), Math.min(top, highest)]
  return low < high ? [left, low, right, high] : box
}

type Placed = { letter: number; box: Rect }

/** PDFium's box of a slanted letter ends behind the point where the next letter begins. */
function widthOf(letters: LettersOfPage, some: readonly number[], isFromTheRight: boolean) {
  const xOf = (letter: number) => originOf(letters, letter)[0]
  const isUpsideDown = !isFromTheRight && xOf(some.at(-1)!) < xOf(some[0]!)
  const inOrder = some
    .map((letter) => {
      const [left, right] = letters.leftRight.subarray(2 * letter, 2 * letter + 2)
      const x = xOf(letter)
      return isUpsideDown ? { start: -x, end: -left! } : { start: x, end: right! }
    })
    .sort((one, other) => one.start - other.start)
  const overlaps = inOrder
    .slice(1)
    .flatMap(({ start }, index) => {
      const before = inOrder[index]!
      return start > before.start ? before.end - start : []
    })
    .sort((one, other) => one - other)
  const slant = Math.max(0, overlaps[overlaps.length >> 1] ?? 0)
  return inOrder.at(-1)!.end - slant - inOrder[0]!.start
}

const [LEEWAY, WIDEST_SPACE] = [0.25, 0.6]
const REACH = 0.5
function lettersInItem(
  { text }: PageEntry,
  item: IndexedItem,
  letters: LettersOfPage,
  [from, to]: TextRange,
): Placed[] | undefined {
  const [start, end] = [Math.max(from, item.start), Math.min(to, item.end)]
  const wanted = keyOf(text.slice(start, end))
  if (!wanted) return []
  const { x, y, w, h, rot } = item
  const whole = text.slice(item.start, item.end)
  const isFromTheRight = FROM_THE_RIGHT.test(whole)
  const startsInItem = (letter: number) => {
    const origin = originOf(letters, letter)
    const isOnLine = rot || Math.abs(origin[1] - y) < REACH * h
    return isOnLine ? distance(origin, [x, y]) : Infinity
  }
  const ofItem = nearest(
    keyedLettersOf(letters),
    keyOf(whole),
    REACH * h + (/^\s/.test(whole) ? w : 0),
    isFromTheRight
      ? (some) => Math.min(...some.map(startsInItem))
      : ([first]) => startsInItem(first!),
  )
  if (!ofItem) return undefined
  const spaces = whole.length - whole.trim().length
  const missing = w - widthOf(letters, ofItem, isFromTheRight)
  const isOfAnotherText = missing < -LEEWAY * h || missing > (LEEWAY + spaces * WIDEST_SPACE) * h
  if (isOfAnotherText && !rot) return undefined
  const before = keyOf(text.slice(item.start, start)).length
  const some = new Set(ofItem.slice(before, before + wanted.length))
  return [...some].map((letter) => ({ letter, box: withinLine(boxOf(letters, letter), item) }))
}

function lettersByItem(
  entry: PageEntry,
  letters: LettersOfPage,
  range: TextRange,
): Placed[][] | undefined {
  const byItem: Placed[][] = []
  for (const item of entry.items) {
    if (!isIn(item, range)) continue
    const some = lettersInItem(entry, item, letters, range)
    if (!some) return undefined
    byItem.push(some)
  }
  return byItem
}

export const placesIfAllFound = (
  entry: PageEntry,
  letters: LettersOfPage,
  range: TextRange,
): Rect[] | undefined =>
  lettersByItem(entry, letters, range)?.flatMap((some) => areasWithoutOtherLetters(letters, some))

const wordsAround = (text: string, [start, end]: TextRange): TextRange => [
  start - /\S*$/.exec(text.slice(0, start))![0].length,
  end + /^\S*/.exec(text.slice(end))![0].length,
]

const EDGE = 0.1
const longerAcross = ([left, bottom, right, top]: Rect): Rect => {
  const edge = EDGE * (top - bottom)
  return [left - edge, bottom, right + edge, top]
}
const longerUpright = ([left, bottom, right, top]: Rect): Rect => {
  const edge = EDGE * (right - left)
  return [left, bottom - edge, right, top + edge]
}

export function placesOfUnsavedWords({ items }: PageEntry, range: TextRange): Rect[] {
  const words = items.filter(({ start, end }) => end - start > 1)
  const areLinesUpright = words.reduce((sum, { w, h }) => sum + h - w, 0) > 0
  return items
    .filter((item) => isIn(item, range))
    .map(({ x, y, w, h }): Rect => [x, y, x + w, y + h])
    .map(areLinesUpright ? longerUpright : longerAcross)
}

export function placesToRedact(
  entry: PageEntry,
  letters: LettersOfPage,
  range: TextRange,
): Rect[] | undefined {
  const byItem = lettersByItem(entry, letters, range)
  if (byItem?.flat().some(({ letter }) => letters.isInvisible[letter]))
    return placesIfAllFound(entry, letters, wordsAround(entry.text, range))?.map(longerAcross)
  return byItem?.flatMap((some) => areasWithoutOtherLetters(letters, some))
}
