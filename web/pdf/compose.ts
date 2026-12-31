import { PDFDict, PDFName, PDFNumber, PDFPageTree, type PDFRef } from 'pdf-lib'
import { writeDestinations } from './compose/destinations'
import { dropXfa } from './compose/form'
import { join } from './compose/join'
import { writeLabels } from './compose/labels'
import { at, cutReferencesTo, name } from './compose/objects'
import { insertBookmarks, movedTo, withoutPages, writeOutline } from './compose/outline'
import { readFillRecords, writeFillRecords } from './compose/fill-records'
import { keepInheritedOn, reduce } from './compose/reduce'
import { openSource, type LostPart, type LostPlace, type Source } from './compose/source'
import './names'
import { dropWhatNothingRefersTo } from './unreferenced'
import { versionOf, writeLike } from './write'

export type { LostPart }

/** A page of one of the files, both counted from 0. */
export type PagePick = { input: number; page: number }
/** What had a name that an earlier file uses as well. */
export type Renamed = {
  input: number
  what: 'field' | 'attachment' | 'destination'
  before: string
  after: string
}
/** What belongs to a file or to its chosen pages, and is not in the new one. */
export type Lost = { input: number; what: LostPart; places: readonly LostPlace[] }
export type Composed = { bytes: Uint8Array; renamed: Renamed[]; lost: Lost[] }

function writePages({ catalog, context }: Source['document'], pages: readonly PDFRef[]): void {
  const tree = PDFPageTree.withContext(context)
  const ref = context.register(tree)
  tree.set(name('Kids'), context.obj([...pages]))
  tree.set(name('Count'), PDFNumber.of(pages.length))
  for (const page of pages) context.lookup(page, PDFDict).set(name('Parent'), ref)
  catalog.set(name('Pages'), ref)
}

const highestVersion = (sources: readonly Source[]): string | undefined =>
  sources
    .flatMap(({ document }) => {
      const later = at(document.catalog, 'Version')
      return [versionOf(document), later instanceof PDFName ? later.decodeText() : undefined]
    })
    .filter((version) => version !== undefined)
    .sort()
    .at(-1)

/**
 * Makes a file of these pages, in this order. What belongs to a page goes with it: bookmarks, links,
 * fields with their values, layers and labels. The first file is the one that the others are added
 * to: its properties, its tags and how it opens stay. The files must have no password.
 */
export async function composePdf(
  inputs: readonly Uint8Array[],
  picks: readonly PagePick[],
): Promise<Composed> {
  if (!picks.length) throw new RangeError('A PDF has at least one page.')
  if (new Set(picks.map(({ input, page }) => `${input} ${page}`)).size < picks.length)
    throw new RangeError('A page can be chosen once.')
  const renamed: Renamed[] = []
  const lost: Lost[] = []
  const sources = await Promise.all(
    inputs.map((bytes, input) => {
      const pages = picks.flatMap((pick) => (pick.input === input ? pick.page : []))
      return openSource(bytes, new Set(pages), (what, places = []) =>
        lost.push({ input, what, places }),
      )
    }),
  )
  const version = highestVersion(sources)
  const fills = sources.map(({ document }) => readFillRecords(document))
  for (const source of sources) {
    keepInheritedOn(source)
    reduce(source)
    if (dropXfa(source.document)) source.lose('xfa')
  }

  const [base, ...added] = sources as [Source, ...Source[]]
  const { document } = base
  const asInBase = [
    <Entry>(entry: Entry) => entry,
    ...added.map((source, index) =>
      join(base, source, (what, names) =>
        names.forEach((each) => renamed.push({ input: index + 1, what, ...each })),
      ),
    ),
  ]
  const pages = picks.map(({ input, page }) => asInBase[input]!(sources[input]!.pages[page]!))
  const positions = new Map(pages.map((page, position) => [page, position]))

  const bookmarks = added.reduce(
    (all, { bookmarks, gone }, index) => {
      const input = index + 1
      const first = picks.findIndex((pick) => pick.input === input)
      const more = movedTo(withoutPages(bookmarks, gone), asInBase[input]!)
      return insertBookmarks(all, more, (page) => (positions.get(page) ?? -1) > first)
    },
    withoutPages(base.bookmarks, base.gone),
  )
  writeOutline(document, bookmarks)
  writeDestinations(document, base.destinations.named)
  writeLabels(
    document,
    picks.map(({ input, page }) => sources[input]!.labels?.[page]),
  )
  writeFillRecords(
    document,
    picks.map(({ input, page }) => fills[input]!.filter(({ pageIndex }) => pageIndex === page)),
  )
  writePages(document, pages)
  document.catalog.delete(name('Version'))
  cutReferencesTo(document, base.gone)
  dropWhatNothingRefersTo(document)
  return { bytes: await writeLike(inputs[0]!, document, version), renamed, lost }
}
