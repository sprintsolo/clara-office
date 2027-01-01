import type { PDFDocumentProxy } from 'pdfjs-dist'
import { rangeRects, type IndexedItem, type PageEntry } from '../../apps/pdf/src/renderer/search'
import type { LettersOfPage } from '../pdf/letters-of-page'
import { around, type Rect } from '../pdf/redact/rects'
import { ipcRenderer } from '../runtime/electron-renderer'
import { LETTERS_OF_PAGES } from '../runtime/pdf-channels'

const PAGES_AT_ONCE = 100

/** Given in parts, so that the worker answers others in between. */
export async function readLettersOf({ numPages }: PDFDocumentProxy): Promise<LettersOfPage[]> {
  const pages: LettersOfPage[] = []
  while (pages.length < numPages) {
    const part = await ipcRenderer.invoke(
      LETTERS_OF_PAGES,
      pages.length,
      Math.min(numPages, pages.length + PAGES_AT_ONCE),
    )
    pages.push(...(part as LettersOfPage[]))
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

const boxOf = ({ boxes }: LettersOfPage, letter: number): Rect => {
  const [left, bottom, right, top] = boxes.subarray(4 * letter, 4 * letter + 4)
  return [left!, bottom!, right!, top!]
}

const distance = ([left, bottom, right, top]: Rect, x: number, y: number) =>
  Math.hypot(Math.max(left - x, 0, x - right), Math.max(bottom - y, 0, y - top))

function nearest(
  letters: LettersOfPage,
  wanted: string,
  [x, y]: readonly [number, number],
  reach: number,
): number | undefined {
  const { key, letterAt } = keyedLettersOf(letters)
  let found: number | undefined
  let least = reach
  for (let at = key.indexOf(wanted); at >= 0; at = key.indexOf(wanted, at + 1)) {
    const ends = [letterAt[at]!, letterAt[at + wanted.length - 1]!]
    const away = distance(around(ends.map((letter) => boxOf(letters, letter))), x, y)
    if (away >= least) continue
    found = at
    least = away
  }
  return found
}

/** One area for letters that stand side by side, and several where others stand between them. */
function areasOf(letters: LettersOfPage, chosen: readonly number[]): Rect[] {
  const isChosen = new Set(chosen)
  const { length } = letters.boxes
  const holdsAnother = ([left, bottom, right, top]: Rect) => {
    for (let at = 0; at < length; at += 4) {
      const x = (letters.boxes[at]! + letters.boxes[at + 2]!) / 2
      const y = (letters.boxes[at + 1]! + letters.boxes[at + 3]!) / 2
      if (x > left && x < right && y > bottom && y < top && !isChosen.has(at / 4)) return true
    }
    return false
  }
  const areas: Rect[] = []
  for (const letter of isChosen) {
    const box = boxOf(letters, letter)
    const last = areas.at(-1)
    const together = last && around([last, box])
    if (together && !holdsAnother(together)) areas[areas.length - 1] = together
    else areas.push(box)
  }
  return areas
}

type Range = readonly [start: number, end: number]

export const isIn = ({ start, end }: IndexedItem, range: Range) =>
  end > range[0] && start < range[1]

/** The letters of a part of an item, or nothing when they are not found where the item is. */
function lettersInItem(
  { text }: PageEntry,
  item: IndexedItem,
  letters: LettersOfPage,
  [from, to]: Range,
): number[] | undefined {
  const [start, end] = [Math.max(from, item.start), Math.min(to, item.end)]
  const wanted = keyOf(text.slice(start, end))
  if (!wanted) return []
  const { letterAt } = keyedLettersOf(letters)

  const whole = keyOf(text.slice(item.start, item.end))
  const ofItem = nearest(letters, whole, [item.x, item.y], item.h)
  if (ofItem !== undefined) {
    const at = ofItem + keyOf(text.slice(item.start, start)).length
    return letterAt.slice(at, at + wanted.length)
  }
  const [estimate] = rangeRects([item], start, end)
  if (!estimate) return undefined
  const middle = [(estimate[0] + estimate[2]) / 2, (estimate[1] + estimate[3]) / 2] as const
  const alone = nearest(letters, wanted, middle, item.h)
  return alone === undefined ? undefined : letterAt.slice(alone, alone + wanted.length)
}

function lettersByItem(
  entry: PageEntry,
  letters: LettersOfPage,
  range: Range,
): number[][] | undefined {
  const byItem: number[][] = []
  for (const item of entry.items) {
    if (!isIn(item, range)) continue
    const some = lettersInItem(entry, item, letters, range)
    if (!some) return undefined
    byItem.push(some)
  }
  return byItem
}

/** The areas of the letters in a range of the text, or nothing when not all of them are found on the page. */
export const placesOf = (
  entry: PageEntry,
  letters: LettersOfPage,
  range: Range,
): Rect[] | undefined =>
  lettersByItem(entry, letters, range)?.flatMap((some) => areasOf(letters, some))

const wordsAround = (text: string, [start, end]: Range): Range => [
  start - /\S*$/.exec(text.slice(0, start))![0].length,
  end + /^\S*/.exec(text.slice(end))![0].length,
]

const EDGE = 0.1
const withEdges = ([left, bottom, right, top]: Rect): Rect => {
  const edge = EDGE * (top - bottom)
  return [left - edge, bottom, right + edge, top]
}

/**
 * Nothing tells where the letters of a word are on a scan, so there the whole word is taken. Recognized words that are
 * not saved yet have no letters in the file, and each is an item.
 */
export function placesToRedact(
  entry: PageEntry,
  letters: LettersOfPage | undefined,
  range: Range,
): Rect[] | undefined {
  if (!letters)
    return entry.items
      .filter((item) => isIn(item, range))
      .map(({ x, y, w, h }) => withEdges([x, y, x + w, y + h]))
  const found = lettersByItem(entry, letters, range)
  if (!found?.flat().some((letter) => letters.unseen[letter]))
    return found?.flatMap((some) => areasOf(letters, some))
  return placesOf(entry, letters, wordsAround(entry.text, range))?.map(withEdges)
}
