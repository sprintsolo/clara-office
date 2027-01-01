import type { PagePick } from '../../../pdf/compose'
import type { PdfBookmark, PdfContent, PdfTarget } from '../contract'
import { EditFailure, WrongPlace } from '../editing'
import { ofKind, type Effect, type Expected } from './effect'

const leavesOut = (effect: Effect, page: number): boolean => {
  if (effect.kind === 'removal') return effect.page === page
  if (effect.kind === 'insertion') return effect.replaces.includes(page)
  return effect.kind === 'order' && effect.isExtract && !effect.pages.includes(page)
}

const pagesInTarget = (target: PdfTarget) => (typeof target === 'string' ? [] : [target.page])

const pagesOfBookmarks = (bookmarks: readonly PdfBookmark[]): number[] =>
  bookmarks.flatMap(({ target, children }) => [
    ...(target ? pagesInTarget(target) : []),
    ...pagesOfBookmarks(children),
  ])

const placesOfField = ({ fields }: PdfContent, name: string) =>
  fields.find(({ place }) => place.field === name)?.widgets.map(({ place }) => place.page) ?? []

function pagesThatItNeeds(effect: Effect, other: Effect, file: PdfContent): readonly number[] {
  switch (effect.kind) {
    case 'properties':
    case 'attachment':
    case 'value':
    case 'redaction':
    case 'stamps':
    case 'protection':
    case 'size':
    case 'sheets':
    case 'parts':
    case 'smaller':
      return []
    case 'bookmarks':
      return pagesOfBookmarks(effect.bookmarks)
    case 'newField':
      return effect.field.widgets.map(({ place }) => place.page)
    case 'widget':
      return placesOfField(file, effect.field).slice(effect.index, effect.index + 1)
    case 'rotation':
      return effect.pages
    case 'order':
      return effect.isExtract ? effect.pages : []
    case 'insertion':
      return other.kind === 'order' && typeof effect.after === 'number'
        ? [...effect.replaces, effect.after]
        : effect.replaces
    case 'link':
      return [effect.page, ...pagesInTarget(effect.target)]
    default:
      return [effect.page]
  }
}

const CHANGING_THE_PAGES = ['order', 'insertion', 'removal']

const isOnEveryPage = (effect: Effect, other: Effect) =>
  effect.kind === 'stamps' && CHANGING_THE_PAGES.includes(other.kind)

function assertEachValueKeepsAPlace(all: readonly Expected[], file: PdfContent): void {
  const { edit: last, effect: now } = all.at(-1)!
  const takesPages = CHANGING_THE_PAGES.includes(now.kind)
  const changed = now.kind === 'value' || now.kind === 'widget' ? now.field : undefined
  if (!takesPages && changed === undefined) return
  if (!all.some(({ effect }) => CHANGING_THE_PAGES.includes(effect.kind))) return
  const placesOf = new Map(file.fields.map(({ place, widgets }) => [place.field, widgets]))
  const removed = new Set(
    ofKind(all, 'widget').flatMap(({ effect: { field, index, change } }) =>
      change === 'removal' ? `${index} ${field}` : [],
    ),
  )
  const isReached = (field: string) =>
    takesPages
      ? placesOf.get(field)?.some(({ place }) => leavesOut(now, place.page))
      : field === changed
  for (const { edit, effect } of ofKind(all, 'value')) {
    if (!isReached(effect.field)) continue
    const places = placesOf
      .get(effect.field)
      ?.filter(
        ({ option }, at) =>
          !removed.has(`${at} ${effect.field}`) &&
          (effect.value === null || option === undefined || option === effect.value),
      )
    const takers = places?.map(({ place }) =>
      all.findLast(({ effect }) => leavesOut(effect, place.page)),
    )
    if (!takers?.length || takers.includes(undefined)) continue
    const other = edit === last ? takers[0]!.edit : edit
    throw new WrongPlace(
      `Edit ${other} does not go with this one: the place for this value of the field ${JSON.stringify(effect.field)} is only on pages that are taken out.`,
      other,
    )
  }
}

export function assertGoesWith(
  now: Expected,
  earlier: readonly Expected[],
  file: PdfContent,
): void {
  const { effect } = now
  assertEachValueKeepsAPlace([...earlier, now], file)
  for (const { edit, effect: other } of earlier) {
    if (effect.kind === 'order' && other.kind === 'order')
      throw new WrongPlace(`Edit ${edit} already gives the pages an order.`, edit)
    if (isOnEveryPage(effect, other) || isOnEveryPage(other, effect))
      throw new WrongPlace(
        `Edit ${edit} does not go with this one: a watermark, a header and a footer go on every page as the file has them. Change the pages first, and set these in the file that comes back.`,
        edit,
      )
    const taken = pagesThatItNeeds(effect, other, file).find((page) => leavesOut(other, page))
    if (taken !== undefined)
      throw new WrongPlace(`Edit ${edit} takes page ${taken} out of the file.`, edit)
    const needed = pagesThatItNeeds(other, effect, file).find((page) => leavesOut(effect, page))
    if (needed !== undefined)
      throw new WrongPlace(`Edit ${edit} needs page ${needed}, which this edit takes out.`, edit)
  }
}

export function planOf(
  expected: readonly Expected[],
  pages: number,
  pagesOfAdded: readonly number[],
): PagePick[] | undefined {
  const insertions = ofKind(expected, 'insertion').map(({ effect }, index) => ({
    after: effect.after,
    isInstead: effect.replaces.length > 0,
    picks: Array.from({ length: pagesOfAdded[index]! }, (_, page) => ({ input: index + 1, page })),
  }))
  const inTurn = [true, false].flatMap((isFirst) =>
    insertions.filter(({ isInstead }) => isInstead === isFirst),
  )
  const picksAfter = (place: number | null | 'last') =>
    inTurn.flatMap(({ after, picks }) => (after === place ? picks : []))
  const [order] = ofKind(expected, 'order')
  const inOrder = order?.effect.pages ?? Array.from({ length: pages }, (_, page) => page)
  const isOut = (page: number) => expected.some(({ effect }) => leavesOut(effect, page))
  const picks = [
    ...picksAfter(null),
    ...inOrder.flatMap((page) => [
      ...(isOut(page) ? [] : [{ input: 0, page }]),
      ...picksAfter(page),
    ]),
    ...picksAfter('last'),
  ]
  if (!picks.length) {
    const last = expected.findLast(({ effect }) => effect.kind === 'removal')!
    throw new EditFailure('apply', last.edit, 'At least one page must remain.')
  }
  const isSame =
    picks.length === pages && picks.every(({ input, page }, at) => !input && page === at)
  return isSame ? undefined : picks
}
