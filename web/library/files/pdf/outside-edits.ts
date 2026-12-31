import type { OutlineEntryInput } from '../../../../apps/pdf/src/shared/ipc'
import type { FieldShape, PdfBookmark, PdfContent } from '../contract'
import { WrongPlace } from '../editing'
import { bytes, like, list, object, orNull } from '../fields'
import { place } from '../rules'
import { ofKind, type Expected } from './effect'
import { coordinate, inBase64, page, pageOf, rule, type PdfRule } from './rule'

const ONE_LINE = like('^[^\\u0000-\\u001f]*[^\\s\\u0000-\\u001f][^\\u0000-\\u001f]*$')
const FILE_NAME = like('^[^\\u0000-\\u001f/\\\\]{1,255}$')
const LEVELS_OF_BOOKMARKS = 6

const bookmarks = (levels: number): FieldShape =>
  list(
    object(
      { title: ONE_LINE, pageIndex: page },
      { top: orNull(coordinate), ...(levels > 1 && { children: bookmarks(levels - 1) }) },
    ),
  )

const allOf = (outline: readonly OutlineEntryInput[]): OutlineEntryInput[] =>
  outline.flatMap((entry) => [entry, ...allOf(entry.children ?? [])])

const notToAPage = (bookmarks: readonly PdfBookmark[]): PdfBookmark | undefined => {
  for (const bookmark of bookmarks) {
    const isToAPage = typeof bookmark.target === 'object'
    const found = isToAPage ? notToAPage(bookmark.children) : bookmark
    if (found) return found
  }
}

const asRead = (
  outline: readonly OutlineEntryInput[],
  way: readonly number[] = [],
): PdfBookmark[] =>
  outline.map(({ title, pageIndex, top, children = [] }, index) => {
    const bookmark = [...way, index]
    return {
      place: { bookmark },
      title: title.trim(),
      target: { page: pageIndex },
      ...(typeof top === 'number' && { top }),
      children: asRead(children, bookmark),
    }
  })

type NewFile = { name: string; bytes: Uint8Array | string; description?: string }
type Attached = { name: string; addedBy: number | null }

function attachedAfter({ attachments }: PdfContent, earlier: readonly Expected[]): Attached[] {
  const before = attachments.map(({ place }) => ({ name: place.attachment, addedBy: null }))
  return ofKind(earlier, 'attachment').reduce<Attached[]>(
    (all, { edit, effect: { name, added } }) =>
      added ? [...all, { name, addedBy: edit }] : all.filter((each) => each.name !== name),
    before,
  )
}

export const OUTSIDE_EDITS: Readonly<Record<string, PdfRule>> = {
  setOutline: rule<{ outline: OutlineEntryInput[] }>(
    { outline: bookmarks(LEVELS_OF_BOOKMARKS) },
    {},
    {
      usage: '{outline:[{title,pageIndex,top?,children?:[…]},…]}',
      limits:
        'These bookmarks take the place of all that the file has, so pass those that stay as well. Each opens a page of the file, at the height "top" when that is given. A file with a bookmark that opens an address keeps the ones it has.',
      placesOf: ({ outline }) => allOf(outline).map(({ pageIndex }) => ({ page: pageIndex })),
      effectOf({ outline }, file, earlier) {
        const [other] = ofKind(earlier, 'bookmarks')
        if (other)
          throw new WrongPlace(`Edit ${other.edit} sets all bookmarks already.`, other.edit)
        const elsewhere = notToAPage(file.bookmarks)
        if (elsewhere)
          throw new WrongPlace(
            `The bookmark ${JSON.stringify(elsewhere.title)} of the file opens no page of it. GenOffice can not write such a bookmark again, so it leaves the bookmarks of this file as they are.`,
          )
        for (const { pageIndex } of allOf(outline)) pageOf(file, pageIndex)
        return { kind: 'bookmarks', bookmarks: asRead(outline) }
      },
      requestOf: ({ outline }) => ({ outline }),
    },
  ),
  addAttachment: rule<NewFile>(
    { name: FILE_NAME, bytes },
    { description: ONE_LINE },
    {
      usage: '{name,bytes,description?}',
      placesOf: ({ name }) => [{ attachment: name }],
      effectOf({ name, bytes, description }, file, earlier) {
        const other = attachedAfter(file, earlier).find((each) => each.name === name)
        if (other)
          throw new WrongPlace(`A file ${JSON.stringify(name)} is attached already.`, other.addedBy)
        const size = Buffer.byteLength(inBase64(bytes), 'base64')
        return { kind: 'attachment', name, added: { size, ...(description && { description }) } }
      },
      requestOf: ({ name, bytes, description }) => ({
        attachments: {
          add: [{ name, bytesBase64: inBase64(bytes), ...(description && { description }) }],
        },
      }),
    },
  ),
  removeAttachment: rule<{ name: string }>(
    { name: place('attachment') },
    {},
    {
      usage: '{name}',
      placesOf: ({ name }) => [{ attachment: name }],
      effectOf({ name }, file, earlier) {
        const found = attachedAfter(file, earlier).filter(
          (each) => each.name === name && each.addedBy === null,
        )
        const called = JSON.stringify(name)
        if (!found.length) throw new WrongPlace(`The file has no attached file ${called}.`)
        if (found.length > 1) throw new WrongPlace(`Two attached files are called ${called}.`)
        return { kind: 'attachment', name }
      },
      requestOf: ({ name }) => ({ attachments: { remove: [name] } }),
    },
  ),
}
