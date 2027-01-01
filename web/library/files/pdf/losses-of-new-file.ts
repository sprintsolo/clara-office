import { lostBesidePages, type PartBesidePages } from '../../../pdf/beside-pages'
import type { Loss, PdfBookmark, PdfContent, PdfPage, Place } from '../contract'

const LOST = {
  bookmarks: 'The new file has no bookmarks, because its pages are others.',
  links: 'These links lead nowhere in the new file.',
  attachments: 'The new file does not have these attached files.',
  properties:
    'The new file does not have these properties. Set the title, the author, the subject and the keywords with an edit of its own.',
  fields:
    'The new file has no form. Its fields are seen with their values, and are no longer filled in. One that is not meant for printing, or that the file can not show, is not seen.',
  comments:
    'The comments and markings are drawn on the page and are a part of it. A note is seen as its sign, without its text. One that is not meant for printing, or of which the file holds no picture, is not seen.',
  labels: 'The new file numbers its pages from 1.',
  tags: 'The new file does not say what its text is, for a screen reader.',
  scripts: 'The new file does not have the scripts that belong to the whole file or to its form.',
  xfa: 'The new file does not have the older form of the kind XFA.',
  layers:
    'The new file has no layers that can be switched on and off. What they show is on the pages.',
  viewerSettings:
    'The new file does not say how a viewer opens it, such as the page or the zoom it begins with.',
  language: 'The new file does not say in which language its text is.',
  articles: 'The new file does not lead a reader from one column to the next.',
  templates: 'The new file does not have the hidden pages from which scripts make new ones.',
  colorProfile:
    'The new file does not say with which color profile it is meant to be printed. Its colors can look slightly different.',
  applicationData: 'The new file does not have what a program kept in it for itself.',
} satisfies Partial<Record<Loss['what'], string>>
const withChildren = (bookmarks: readonly PdfBookmark[]): PdfBookmark[] =>
  bookmarks.flatMap((bookmark) => [bookmark, ...withChildren(bookmark.children)])

type File = { content: PdfContent; bytes: Uint8Array }

export async function lossesOfNewFile(was: File, is: File): Promise<Loss[]> {
  const [before, after] = [was.content, is.content]
  const beside = await lostBesidePages(was.bytes, is.bytes)
  const keepsAny = (of: (page: PdfPage) => readonly unknown[]) =>
    after.pages.some((page) => of(page).length)
  const links = before.pages.flatMap(({ links }) => links)
  const keepsAddresses = keepsAny(({ links }) => links)
  const comments = before.pages.flatMap(({ annotations }) => annotations)
  const keepsComments = keepsAny(({ annotations }) => annotations)
  const places: Record<Exclude<keyof typeof LOST, PartBesidePages>, Place[]> = {
    bookmarks: withChildren(before.bookmarks).map(({ place }) => place),
    links: links
      .filter(({ target }) => !keepsAddresses || typeof target !== 'string')
      .map(({ place }) => place),
    attachments: [
      ...before.attachments,
      ...(keepsComments ? [] : comments.filter(({ file }) => file)),
    ].map(({ place }) => place),
    properties: [
      ...(['title', 'author', 'subject', 'keywords'] as const).filter(
        (name) => before.properties[name] && !after.properties[name],
      ),
      ...beside.properties,
    ].map((property) => ({ property })),
    fields: before.fields.map(({ place }) => place),
    comments: keepsComments ? [] : comments.filter(({ file }) => !file).map(({ place }) => place),
    labels: before.pages.filter(({ label }) => label).map(({ place }) => place),
  }
  const lost = Object.entries(places).filter(([, places]) => places.length)
  if (beside.parts.includes('tags') || (before.hasTags && !after.hasTags))
    lost.push(['tags', before.pages.map(({ place }) => place)])
  for (const part of beside.parts) if (part !== 'tags') lost.push([part, []])
  return lost.map(([what, places]) => ({
    what: what as keyof typeof LOST,
    reason: LOST[what as keyof typeof LOST],
    places,
  }))
}
