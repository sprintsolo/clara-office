import { PDFDict, PDFNumber, PDFRef, type PDFDocument, type PDFObject } from 'pdf-lib'
import { at, dictAt, name, type Refs } from './objects'
import type { Destinations } from './destinations'

export type Bookmark = {
  ref: PDFRef
  page?: PDFRef
  leadsOutside: boolean
  isOpen: boolean
  children: Bookmark[]
}

export function readOutline(
  { catalog, context }: PDFDocument,
  { pageOf }: Destinations,
): Bookmark[] {
  const seen = new Set<PDFObject>()
  const under = (parent: PDFDict | undefined): Bookmark[] => {
    const bookmarks: Bookmark[] = []
    let entry = parent?.get(name('First'))
    while (entry) {
      const dict = context.lookup(entry)
      if (!(dict instanceof PDFDict) || seen.has(dict)) break
      seen.add(dict)
      const action = dictAt(dict, 'A')
      const count = at(dict, 'Count')
      bookmarks.push({
        ref: entry instanceof PDFRef ? entry : context.register(dict),
        page: pageOf(
          dict.get(name('Dest')) ??
            (at(action, 'S') === name('GoTo') ? action!.get(name('D')) : undefined),
        ),
        leadsOutside: !!action && at(action, 'S') !== name('GoTo'),
        isOpen: count instanceof PDFNumber && count.asNumber() > 0,
        children: under(dict),
      })
      entry = dict.get(name('Next'))
    }
    return bookmarks
  }
  return under(dictAt(catalog, 'Outlines'))
}

export const withoutPages = (bookmarks: readonly Bookmark[], gone: Refs): Bookmark[] =>
  bookmarks.flatMap((bookmark) => {
    const children = withoutPages(bookmark.children, gone)
    const stays = bookmark.page
      ? !gone.has(bookmark.page)
      : bookmark.leadsOutside || children.length > 0 || bookmark.children.length === 0
    return stays ? { ...bookmark, children } : children
  })

export function writeOutline(
  { catalog, context }: PDFDocument,
  bookmarks: readonly Bookmark[],
): void {
  if (!bookmarks.length) return void catalog.delete(name('Outlines'))
  const set = (dict: PDFDict, key: string, value: PDFObject | undefined) =>
    value ? dict.set(name(key), value) : dict.delete(name(key))
  const write = (parent: PDFRef, children: readonly Bookmark[]): number => {
    const shown = children.map((child, index) => {
      const dict = context.lookup(child.ref, PDFDict)
      set(dict, 'Parent', parent)
      set(dict, 'Prev', children[index - 1]?.ref)
      set(dict, 'Next', children[index + 1]?.ref)
      const under = write(child.ref, child.children)
      set(dict, 'Count', under ? PDFNumber.of(child.isOpen ? under : -under) : undefined)
      return 1 + (child.isOpen ? under : 0)
    })
    const dict = context.lookup(parent, PDFDict)
    set(dict, 'First', children[0]?.ref)
    set(dict, 'Last', children.at(-1)?.ref)
    return shown.reduce((sum, count) => sum + count, 0)
  }
  const outline = context.obj({ Type: 'Outlines' })
  const ref = context.register(outline)
  outline.set(name('Count'), PDFNumber.of(write(ref, bookmarks)))
  catalog.set(name('Outlines'), ref)
}

export const movedTo = (
  bookmarks: readonly Bookmark[],
  moved: (ref: PDFRef) => PDFRef,
): Bookmark[] =>
  bookmarks.map((bookmark) => ({
    ...bookmark,
    ref: moved(bookmark.ref),
    page: bookmark.page && moved(bookmark.page),
    children: movedTo(bookmark.children, moved),
  }))

export function insertBookmarks(
  bookmarks: readonly Bookmark[],
  added: readonly Bookmark[],
  isBehind: (page: PDFRef) => boolean,
): Bookmark[] {
  const firstPage = ({ page, children }: Bookmark): PDFRef | undefined =>
    page ?? children.map(firstPage).find(Boolean)
  const index = bookmarks.findIndex((bookmark) => {
    const page = firstPage(bookmark)
    return page !== undefined && isBehind(page)
  })
  return bookmarks.toSpliced(index < 0 ? bookmarks.length : index, 0, ...added)
}
