import type { PDFDocumentProxy } from 'pdfjs-dist'
import { rangeRects, type IndexedItem, type PageEntry } from '../../apps/pdf/src/renderer/search'
import type { LettersOfPage } from '../pdf/letters-of-page'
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

const distance = ([left, bottom, right, top]: Rect, x: number, y: number) =>
  Math.hypot(Math.max(left - x, 0, x - right), Math.max(bottom - y, 0, y - top))

type Expected = { start: readonly [x: number, y: number]; reach: number; rects: readonly Rect[] }

const apart = (box: Rect, other: Rect) =>
  Math.abs(box[0] - other[0]) +
  Math.abs(box[2] - other[2]) +
  Math.abs(box[1] + box[3] - other[1] - other[3]) / 2

function nearest(
  letters: LettersOfPage,
  wanted: string,
  { start: [x, y], reach, rects }: Expected,
): number | undefined {
  const { key, letterAt } = keyedLettersOf(letters)
  let found: number | undefined
  let least = Infinity
  for (let at = key.indexOf(wanted); at >= 0; at = key.indexOf(wanted, at + 1)) {
    const [first, last] = [letterAt[at]!, letterAt[at + wanted.length - 1]!]
    const box = around([boxOf(letters, first), boxOf(letters, last)])
    if (distance(box, x, y) >= reach) continue
    const away = rects.length
      ? Math.min(...rects.map((rect) => apart(box, rect)))
      : distance(boxOf(letters, first), x, y)
    if (away >= least) continue
    found = at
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
  const { letterAt } = keyedLettersOf(letters)
  const placed = (at: number) =>
    [...new Set(letterAt.slice(at, at + wanted.length))].map((letter) => ({
      letter,
      box: withinLine(boxOf(letters, letter), item),
    }))

  const { x, y, w, h, rot } = item
  const reach = REACH * h
  const wholeText = text.slice(item.start, item.end)
  const whole = keyOf(wholeText)
  const fromTheLeft: Rect = [x, y, x + w, y + h]
  const fromTheRight: Rect = [x - w, y, x, y + h]
  const rects = rot ? [] : [fromTheLeft, fromTheRight]
  const ofItem = nearest(letters, whole, { start: [x, y], reach, rects })
  if (ofItem !== undefined) {
    const ends = [letterAt[ofItem]!, letterAt[ofItem + whole.length - 1]!]
    const [left, , right] = around(ends.map((letter) => boxOf(letters, letter)))
    const isOfAnotherText = !rot && wholeText.trim() === wholeText && Math.abs(right - left - w) > h
    if (isOfAnotherText) return undefined
    return placed(ofItem + keyOf(text.slice(item.start, start)).length)
  }
  const [estimate] = rangeRects([item], start, end)
  if (!estimate) return undefined
  const middle = (estimate[0] + estimate[2]) / 2
  const alone = nearest(letters, wanted, { start: [middle, y], reach, rects: [estimate] })
  return alone === undefined ? undefined : placed(alone)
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
function longerAlongTheLine([left, bottom, right, top]: Rect): Rect {
  const [width, height] = [right - left, top - bottom]
  const edge = EDGE * Math.min(width, height)
  return width >= height
    ? [left - edge, bottom, right + edge, top]
    : [left, bottom - edge, right, top + edge]
}

export const placesOfUnsavedWords = ({ items }: PageEntry, range: TextRange): Rect[] =>
  items
    .filter((item) => isIn(item, range))
    .map(({ x, y, w, h }) => longerAlongTheLine([x, y, x + w, y + h]))

export function placesToRedact(
  entry: PageEntry,
  letters: LettersOfPage,
  range: TextRange,
): Rect[] | undefined {
  const byItem = lettersByItem(entry, letters, range)
  if (byItem?.flat().some(({ letter }) => letters.isOnScan[letter]))
    return placesIfAllFound(entry, letters, wordsAround(entry.text, range))?.map(longerAlongTheLine)
  return byItem?.flatMap((some) => areasWithoutOtherLetters(letters, some))
}
