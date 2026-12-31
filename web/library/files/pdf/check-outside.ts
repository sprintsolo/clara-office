import type { Change, PdfBookmark, PdfContent } from '../contract'
import { differ, same } from './difference'
import { ofKind, type Expected } from './effect'

const ROUNDING_OF_GENOFFICE = 0.01

const isAsDue = (due: readonly PdfBookmark[], found: readonly PdfBookmark[]): boolean =>
  due.length === found.length &&
  due.every(({ top, children, ...rest }, index) => {
    const { top: foundTop, children: foundChildren, ...foundRest } = found[index]!
    const isAtItsHeight =
      top === undefined || foundTop === undefined
        ? top === foundTop
        : Math.abs(top - foundTop) <= ROUNDING_OF_GENOFFICE
    return isAtItsHeight && same(rest, foundRest) && isAsDue(children, foundChildren)
  })

function compareBookmarks(
  before: PdfContent,
  after: PdfContent,
  expected: readonly Expected[],
): Change[] {
  const [set] = ofKind(expected, 'bookmarks')
  if (!isAsDue(set?.effect.bookmarks ?? before.bookmarks, after.bookmarks))
    differ('The new file does not have the bookmarks that it should have.', set?.edit ?? null)
  if (!set) return []
  const first = (all: readonly PdfBookmark[]) => all[0]?.place ?? null
  return [{ edit: set.edit, before: first(before.bookmarks), after: first(after.bookmarks) }]
}

const inOrder = (attachments: PdfContent['attachments']) =>
  attachments
    .map(({ place, size, description = '' }) =>
      JSON.stringify([place.attachment, size, description]),
    )
    .sort()

function compareAttachments(
  before: PdfContent,
  after: PdfContent,
  expected: readonly Expected[],
): Change[] {
  let due = before.attachments
  const changes = ofKind(expected, 'attachment').map(
    ({ edit, effect: { name, added } }): Change => {
      const place = { attachment: name }
      due = added
        ? [...due, { place, ...added }]
        : due.filter(({ place }) => place.attachment !== name)
      return { edit, before: added ? null : place, after: added ? place : null }
    },
  )
  if (!same(inOrder(due), inOrder(after.attachments)))
    differ(
      'The new file does not have the attached files that it should have.',
      changes.length === 1 ? changes[0]!.edit : null,
    )
  return changes
}

export const compareOutside = (
  before: PdfContent,
  after: PdfContent,
  expected: readonly Expected[],
): Change[] => [
  ...compareBookmarks(before, after, expected),
  ...compareAttachments(before, after, expected),
]
