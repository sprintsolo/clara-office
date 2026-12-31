import type { Change, Loss, PdfContent, PdfPage, PdfRect, Place } from '../contract'
import { differ, same } from './difference'
import type { EffectOf } from './effect'

type Compared = { changes: Change[]; lost: Loss[] }

/** What depends on where a thing is, and how large it is drawn. */
const PLACED = new Set(['rect', 'box', 'annot', 'fontSize', 'top', 'widgets'])
const withoutPlaces = (value: unknown) =>
  JSON.parse(
    JSON.stringify(value, (name, each) => (PLACED.has(name) ? undefined : each)),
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
const isClose = (a: readonly number[], b: readonly number[]) =>
  a.every((side, index) => Math.abs(side - b[index]!) < ROUNDING)

/** All pages are of another size, and the file says what it did. */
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
    if (!isClose(sizeOf(now), [width, height]))
      differ(`Page ${page} of the new file has another size.`, edit, { page })
    if (lettersOf(now) !== lettersOf(was[page]!) || !same(saidOn(now), saidOn(was[page]!)))
      differ(`Page ${page} of the new file does not hold what it did.`, edit, { page })
  }
  return { changes: is.map(({ place }) => ({ edit, before: place, after: place })), lost: [] }
}

const LOST: Readonly<Record<Exclude<Loss['what'], 'tags' | 'calculation'>, string>> = {
  bookmarks: 'The new file has no bookmarks, because its pages are others.',
  links: 'These links lead nowhere in the new file.',
  attachments: 'The new file has no attached files.',
  properties: 'The new file does not have these properties. Set them with an edit of its own.',
  fields:
    'The new file has no form. Its fields are seen with their values, and are no longer filled in.',
  comments:
    'The comments and markings are seen, and are a part of the page. A note is seen as its sign, without its text.',
}
const NO_TAGS = 'The new file does not say what its text is, for a screen reader.'

/** GenOffice makes a new file of the pages, without what the old one says beside them. */
function lossesOf(before: PdfContent, after: PdfContent): Loss[] {
  const keepsAny = (of: (page: PdfPage) => readonly unknown[]) =>
    after.pages.some((page) => of(page).length)
  const links = before.pages.flatMap(({ links }) => links)
  const keepsAddresses = keepsAny(({ links }) => links)
  const places: Record<keyof typeof LOST, Place[]> = {
    bookmarks: before.bookmarks.map(({ place }) => place),
    links: links
      .filter(({ target }) => !keepsAddresses || typeof target !== 'string')
      .map(({ place }) => place),
    attachments: before.attachments.map(({ place }) => place),
    properties: (['title', 'author', 'subject', 'keywords'] as const)
      .filter((name) => before.properties[name] && !after.properties[name])
      .map((property) => ({ property })),
    fields: before.fields.map(({ place }) => place),
    comments: keepsAny(({ annotations }) => annotations)
      ? []
      : before.pages.flatMap(({ annotations }) => annotations.map(({ place }) => place)),
  }
  const lost = Object.entries(places).map(([what, places]) => ({
    what: what as keyof typeof LOST,
    reason: LOST[what as keyof typeof LOST],
    places,
  }))
  const tags: Loss[] =
    before.hasTags && !after.hasTags
      ? [{ what: 'tags', reason: NO_TAGS, places: before.pages.map(({ place }) => place) }]
      : []
  return [...lost.filter(({ places }) => places.length), ...tags]
}

function without(letters: string, taken: string): string | undefined {
  const left = Map.groupBy(letters, (letter) => letter)
  for (const letter of taken) if (!left.get(letter)?.pop()) return letter
}

/** Each sheet has the letters of its pages, and those of the comments and fields that are drawn now. */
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
    if (without(lettersOf(after.pages[page]!), pages.map(lettersOf).join('')))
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
    lost: lossesOf(before, after),
  }
}

const areaOf = ([left, bottom, right, top]: PdfRect) => (right - left) * (top - bottom)
const LARGEST_GAP = 0.01

/** The parts of a page hold all of it, and show it once. */
export function compareParts(
  before: PdfContent,
  after: PdfContent,
  { edit, effect: { perPage } }: { edit: number; effect: EffectOf<'parts'> },
): Compared {
  if (after.pages.length !== before.pages.length * perPage)
    differ('The new file has another number of pages.', edit)
  for (const [page, was] of before.pages.entries()) {
    const parts = after.pages.slice(page * perPage, (page + 1) * perPage)
    const shown = parts.reduce((sum, { box }) => sum + areaOf(box), 0) / areaOf(was.box)
    if (
      Math.abs(shown - 1) > LARGEST_GAP ||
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
    lost: lossesOf(before, after),
  }
}
