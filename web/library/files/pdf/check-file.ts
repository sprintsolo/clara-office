import type { Change, Loss, PdfContent, PdfPage, PdfRect } from '../contract'
import { differ, same } from './difference'
import type { EffectOf } from './effect'

type Compared = { changes: Change[]; lost: Loss[] }

const CHANGES_WITH_SIZE = new Set(['rect', 'box', 'annot', 'fontSize', 'top', 'widgets'])
const withoutPlaces = (value: unknown) =>
  JSON.parse(
    JSON.stringify(value, (name, each) => (CHANGES_WITH_SIZE.has(name) ? undefined : each)),
  ) as unknown

const lettersOf = ({ lines }: PdfPage) =>
  lines
    .map(({ text }) => text)
    .join('')
    .replace(/\s/g, '')
const saidOn = ({ rotation, label, annotations, links }: PdfPage) =>
  withoutPlaces({ rotation, label, annotations, links })
const sizeOf = ({ box: [left, bottom, right, top], rotation }: PdfPage) =>
  rotation % 180 ? [top - bottom, right - left] : [right - left, top - bottom]

const ROUNDING = 0.01
export const isClose = (a: readonly number[], b: readonly number[]) =>
  a.every((side, index) => Math.abs(side - b[index]!) < ROUNDING)

export function compareResized(
  before: PdfContent,
  after: PdfContent,
  { edit, effect: { width, height } }: { edit: number; effect: EffectOf<'size'> },
): Compared {
  const { pages: was, signatures: _, ...rest } = before
  const { pages: is, signatures: __, ...restNow } = after
  if (was.length !== is.length || !same(withoutPlaces(rest), withoutPlaces(restNow)))
    differ('The new file has lost or changed something that is not on its pages.', edit)
  for (const [page, now] of is.entries()) {
    if (!isClose(sizeOf(now), [width, height]) && !isClose(now.box, was[page]!.box))
      differ(`Page ${page} of the new file has another size.`, edit, { page })
    if (lettersOf(now) !== lettersOf(was[page]!) || !same(saidOn(now), saidOn(was[page]!)))
      differ(`Page ${page} of the new file does not hold what it did.`, edit, { page })
  }
  return { changes: is.map(({ place }) => ({ edit, before: place, after: place })), lost: [] }
}

function firstMissing(letters: string, needed: string): string | undefined {
  const left = Map.groupBy(letters, (letter) => letter)
  for (const letter of needed) if (!left.get(letter)?.pop()) return letter
}

export function compareSheets(
  before: PdfContent,
  after: PdfContent,
  { edit, effect: { perSheet } }: { edit: number; effect: EffectOf<'sheets'> },
): Compared {
  if (after.pages.length !== Math.ceil(before.pages.length / perSheet))
    differ('The new file has another number of sheets.', edit)
  const sheetOf = (page: number) => Math.floor(page / perSheet)
  const pagesOf = Map.groupBy(before.pages, ({ place }) => sheetOf(place.page))
  for (const [page, pages] of pagesOf)
    if (firstMissing(lettersOf(after.pages[page]!), pages.map(lettersOf).join('')))
      differ(
        `Sheet ${page} of the new file does not show all text of its pages.`,
        edit,
        ...pages.map(({ place }) => place),
      )
  return {
    changes: before.pages.map(({ place }) => ({
      edit,
      before: place,
      after: { page: sheetOf(place.page) },
    })),
    lost: [],
  }
}

const surfaceOf = ([left, bottom, right, top]: PdfRect) => (right - left) * (top - bottom)
const LARGEST_GAP = 0.01

export function compareParts(
  before: PdfContent,
  after: PdfContent,
  { edit, effect: { perPage } }: { edit: number; effect: EffectOf<'parts'> },
): Compared {
  if (after.pages.length !== before.pages.length * perPage)
    differ('The new file has another number of pages.', edit)
  for (const [page, was] of before.pages.entries()) {
    const parts = after.pages.slice(page * perPage, (page + 1) * perPage)
    const shareShown = parts.reduce((sum, { box }) => sum + surfaceOf(box), 0) / surfaceOf(was.box)
    if (
      Math.abs(shareShown - 1) > LARGEST_GAP ||
      parts.some((part) => lettersOf(part) !== lettersOf(was))
    )
      differ(`The parts of page ${page} in the new file are not the whole page.`, edit, was.place)
  }
  return {
    changes: after.pages.map(({ place }) => ({
      edit,
      before: { page: Math.floor(place.page / perPage) },
      after: place,
    })),
    lost: [],
  }
}
