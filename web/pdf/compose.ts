import { PDFName } from 'pdf-lib'
import { writeDestinations } from './compose/destinations'
import { asksForNewLooks, dropXfa, formOf, hasLooks } from './compose/form'
import { join } from './compose/join'
import { writeLabels } from './compose/labels'
import { at, cutReferencesTo, name } from './compose/objects'
import { insertBookmarks, movedTo, withoutPages, writeOutline } from './compose/outline'
import { readFillRecords, writeFillRecords } from './compose/fill-records'
import { keepInheritedOn, writePages } from './compose/pages'
import { reduce } from './compose/reduce'
import { numberFromOne } from './compose/renumber'
import { openSource, type LostPart, type LostPlace, type Source } from './compose/source'
import './names'
import { dropWhatNothingRefersTo } from './unreferenced'
import { hasPackedObjects, versionOf, writeLike } from './write'

export type { LostPart }

export type PagePick = { input: number; page: number }
export type Renamed = {
  input: number
  what: 'field' | 'attachment' | 'destination'
  before: string
  after: string
}
export type Lost = { input: number; what: LostPart; places: readonly LostPlace[] }
export type Composed = { bytes: Uint8Array; renamed: Renamed[]; lost: Lost[] }

const highestVersion = (sources: readonly Source[]): string | undefined =>
  sources
    .flatMap(({ document }) => {
      const later = at(document.catalog, 'Version')
      return [versionOf(document), later instanceof PDFName ? later.decodeText() : undefined]
    })
    .filter((version) => version !== undefined)
    .sort()
    .at(-1)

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
      return openSource(bytes, new Set(pages), (what, places = []) => {
        if (!lost.some((other) => other.input === input && other.what === what))
          lost.push({ input, what, places })
      })
    }),
  )
  const version = highestVersion(sources)
  const fills = sources.map(({ document }) => readFillRecords(document))
  for (const source of sources) {
    keepInheritedOn(source.document, source.chosen)
    reduce(source)
    if (dropXfa(source.document)) source.lose('xfa')
  }
  if (sources.some(({ document }) => asksForNewLooks(formOf(document))))
    for (const { document, lose } of sources) if (hasLooks(formOf(document))) lose('looksOfFields')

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
  numberFromOne(document)
  const like = inputs.find(hasPackedObjects) ?? inputs[0]!
  return { bytes: await writeLike(like, document, version), renamed, lost }
}
