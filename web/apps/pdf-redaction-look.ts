import type { Picture } from '../library/files/pdf/look'
import { looksOtherwise } from '../library/files/pdf/pictures'
import type { Area } from '../pdf/redact'
import { hasMiddleOf, meet, type Rect } from '../pdf/redact/rects'
import { LONGEST_SIDE, lookAtPages, type DrawnPage } from './pdf-drawn-page'

type Place = { page: number; rect?: Rect }

function differIn(rect: Rect, one: Picture, other: Picture): boolean {
  const { width, height, pixelsOf } = one
  const [left, top, right, bottom] = pixelsOf(rect)
  const [from, to] = [Math.max(0, Math.floor(left)), Math.min(width, Math.ceil(right))]
  for (let row = Math.max(0, Math.floor(top)); row < Math.min(height, bottom); row++) {
    const [start, end] = [(row * width + from) * 4, (row * width + to) * 4]
    const same = Buffer.compare(
      one.pixelsInBgrx.subarray(start, end),
      other.pixelsInBgrx.subarray(start, end),
    )
    if (same !== 0) return true
  }
  return false
}

function hasSomethingDrawn([left, bottom, right, top]: Rect, picture: Picture): boolean {
  const { width, height, pixelsInBgrx, pixelsOf } = picture
  const quarter = (top - bottom) / 4
  const middle = pixelsOf([left, bottom + quarter, right, top - quarter]).map(Math.round)
  const [from, first, to, last] = middle as [number, number, number, number]
  const colours = new Set<number>()
  const view = new DataView(pixelsInBgrx.buffer, pixelsInBgrx.byteOffset)
  for (let row = Math.max(0, first); row < Math.min(height, last); row++)
    for (let column = Math.max(0, from); column < Math.min(width, to); column++)
      colours.add(view.getUint32((row * width + column) * 4))
  return colours.size > 1
}

function whichAreSeen(page: DrawnPage, rects: readonly Rect[]): boolean[] {
  const letters = page.letters()
  const found = rects.map((rect) => letters.filter((letter) => hasMiddleOf(rect, letter.rect)))
  const before = page.picture({ withAnnotations: true })
  page.hide(new Set(found.flat().map(({ object }) => object)))
  const after = page.picture({ withAnnotations: true })
  return rects.map(
    (rect, index) =>
      !found[index]!.length || differIn(rect, before, after) || hasSomethingDrawn(rect, after),
  )
}

export async function pagesByWhatIsSeen(
  file: Uint8Array,
  places: readonly Place[],
): Promise<{ seen: number[]; unseen: number[] }> {
  const seen = places.flatMap(({ page, rect }) => (rect ? [] : [page]))
  const unseen: number[] = []
  const rectsOn = Map.groupBy(
    places.flatMap(({ page, rect }) => (rect ? [{ page, rect }] : [])),
    ({ page }) => page,
  )
  const looked = await lookAtPages(file, rectsOn.keys(), (page, index) =>
    whichAreSeen(
      page,
      rectsOn.get(index)!.map(({ rect }) => rect),
    ),
  )
  for (const [page, areSeen] of looked)
    for (const isSeen of areSeen) (isSeen ? seen : unseen).push(page)
  return { seen, unseen }
}

const OVERHANG_OF_SLANTED_LETTERS = 0.35
const wider = ([left, bottom, right, top]: Rect, by: number): Rect => [
  left - by,
  bottom - by,
  right + by,
  top + by,
]
const withOverhang = (rect: Rect): Rect =>
  wider(rect, (rect[3] - rect[1]) * OVERHANG_OF_SLANTED_LETTERS)

export async function pagesThatLookOtherwise(
  before: Uint8Array,
  after: Uint8Array,
  areas: readonly Area[],
): Promise<number[]> {
  const pages = new Set(areas.map(({ page }) => page))
  const look = (page: DrawnPage) => ({
    picture: page.picture({ withAnnotations: false }),
    pixel: page.longestSide / LONGEST_SIDE,
    letters: page.letters().map(({ rect }) => rect),
  })
  const [was, is] = [await lookAtPages(before, pages, look), await lookAtPages(after, pages, look)]
  return [...pages].filter((index) => {
    const { picture, pixel, letters } = was.get(index)!
    const covered = areas.flatMap(({ page, rect }) => (page === index ? [wider(rect, pixel)] : []))
    const cut = letters.filter((letter) => covered.some((area) => meet(area, letter)))
    const now = is.get(index)!
    const mayDiffer = [...covered, ...cut.map(withOverhang)]
    return looksOtherwise(picture, now.picture, mayDiffer, now.letters.map(withOverhang))
  })
}
