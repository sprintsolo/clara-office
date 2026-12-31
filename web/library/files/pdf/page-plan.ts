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

/** A field can be on several pages, and goes with the last of them. */
function assertValuesStay(all: readonly Expected[], file: PdfContent): void {
  const takesOut = (page: number) => all.findLast(({ effect }) => leavesOut(effect, page))
  for (const { edit, effect } of ofKind(all, 'value')) {
    const removed = ofKind(all, 'widget').filter(
      (other) => other.effect.field === effect.field && other.effect.change === 'removal',
    )
    const pages = placesOfField(file, effect.field).filter(
      (_, index) => !removed.some((other) => other.effect.index === index),
    )
    const takers = pages.map(takesOut)
    if (!pages.length || takers.includes(undefined)) continue
    const last = all.at(-1)!.edit
    const other = edit === last ? takers[0]!.edit : edit
    throw new WrongPlace(
      `Edit ${other} does not go with this one: the field ${JSON.stringify(effect.field)} is only on pages that are taken out.`,
      other,
    )
  }
}

/** Every edit means the file as it was passed in, so none can need a page that another takes away. */
export function assertGoesWith(
  now: Expected,
  earlier: readonly Expected[],
  file: PdfContent,
): void {
  const { effect } = now
  assertValuesStay([...earlier, now], file)
  for (const { edit, effect: other } of earlier) {
    if (effect.kind === 'order' && other.kind === 'order')
      throw new WrongPlace(`Edit ${edit} already gives the pages an order.`, edit)
    const taken = pagesThatItNeeds(effect, other, file).find((page) => leavesOut(other, page))
    if (taken !== undefined)
      throw new WrongPlace(`Edit ${edit} takes page ${taken} out of the file.`, edit)
    const needed = pagesThatItNeeds(other, effect, file).find((page) => leavesOut(effect, page))
    if (needed !== undefined)
      throw new WrongPlace(`Edit ${edit} needs page ${needed}, which this edit takes out.`, edit)
  }
}

/**
 * The pages of the new file. Input 0 is the file itself, and the others are those that the edits
 * bring, in their order. Undefined when every page stays where it is.
 */
export function planOf(
  expected: readonly Expected[],
  pages: number,
  pagesOfAdded: readonly number[],
): PagePick[] | undefined {
  const insertions = ofKind(expected, 'insertion').map(({ effect }, index) => ({
    after: effect.after,
    picks: Array.from({ length: pagesOfAdded[index]! }, (_, page) => ({ input: index + 1, page })),
  }))
  const picksAfter = (place: number | null | 'last') =>
    insertions.flatMap(({ after, picks }) => (after === place ? picks : []))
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
