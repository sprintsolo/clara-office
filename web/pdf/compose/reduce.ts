import { PDFRawStream, PDFRef, type PDFDict, type PDFDocument } from 'pdf-lib'
import { dropWhatNothingRefersTo } from '../unreferenced'
import { dropActions, dropWaysTo, writeDestinations } from './destinations'
import { dropFields, keepOnlyFontsInUse } from './form'
import { dropLayers } from './layers'
import { at, bytesIn, dictAt, dictOf, itemsAt, name } from './objects'
import { pageAt } from './pages'
import { rectOf, type LostPlace, type Source } from './source'
import { keepOnlyShown } from './shown'
import { dropTags } from './tags'

const annotationsOf = (document: PDFDocument, page: PDFRef) =>
  itemsAt(pageAt(document, page), 'Annots')

function lookForLostLinks(
  { document, pages, chosen }: Source,
  had: ReadonlySet<PDFDict>,
): LostPlace[] {
  return pages.flatMap((ref, page) =>
    chosen.has(ref)
      ? annotationsOf(document, ref).flatMap((entry) => {
          const annotation = dictOf(document.context.lookup(entry))
          return annotation && had.has(annotation) ? { page, rect: rectOf(annotation) } : []
        })
      : [],
  )
}

/** Articles lead from one page to another (ISO 32000-2, 12.4.3). */
export function dropArticles({ document, chosen, lose }: Source): void {
  for (const page of chosen) pageAt(document, page).delete(name('B'))
  dropActions(document, (action) => at(action, 'S') === name('Thread'))
  if (document.catalog.delete(name('Threads'))) lose('articles')
}

/** The names by which pages, bookmarks and scripts find something. The others are for programs. */
const KEPT_NAMES = ['Dests', 'EmbeddedFiles', 'JavaScript'].map(name)
const OF_PROGRAMS = ['PieceInfo', 'DPartRoot', 'SpiderInfo'].map(name)

/** A program can keep its own copy of the pages that it made here. */
export function dropApplicationData({ document, chosen, lose }: Source): void {
  const { catalog } = document
  const names = dictAt(catalog, 'Names')
  if (names?.delete(name('Templates'))) lose('templates')
  const others = names?.keys().filter((key) => !KEPT_NAMES.includes(key)) ?? []
  for (const page of chosen) pageAt(document, page).delete(name('DPart'))
  const had = [
    ...OF_PROGRAMS.map((key) => catalog.delete(key)),
    ...others.map((key) => names!.delete(key)),
  ]
  if (had.includes(true)) lose('applicationData')
}

const SMALL_PICTURES = /<(\w+):Thumbnails\b[^>]*>.*?<\/\1:Thumbnails>/gs

/** Programs put small pictures of the pages there (XMP Specification, Part 2, `xmp:Thumbnails`). */
function dropPictureInMetadata({ catalog, context }: PDFDocument): void {
  const metadata = at(catalog, 'Metadata')
  if (!(metadata instanceof PDFRawStream)) return
  const packet = new TextDecoder().decode(bytesIn(metadata))
  const without = packet.replace(SMALL_PICTURES, '')
  if (without === packet) return
  const stream = context.stream(new TextEncoder().encode(without), {
    Type: 'Metadata',
    Subtype: 'XML',
  })
  catalog.set(name('Metadata'), context.register(stream))
}

export function reduce(source: Source): void {
  const { document, chosen, gone, destinations, lose } = source
  if (!gone.size) return
  const staying = new Set(Array.from(chosen, (page) => annotationsOf(document, page)).flat())
  for (const page of [...gone])
    for (const annotation of annotationsOf(document, page))
      if (annotation instanceof PDFRef && !staying.has(annotation)) gone.add(annotation)

  const lostLinks = lookForLostLinks(source, dropWaysTo(document, destinations, gone))
  if (lostLinks.length) lose('links', lostLinks)
  writeDestinations(document, destinations.named)
  dropArticles(source)
  dropFields(document, gone, staying)
  dropApplicationData(source)
  const own = Array.from(chosen, (page) => pageAt(document, page).delete(name('PieceInfo')))
  if (own.includes(true)) lose('applicationData')
  dropPictureInMetadata(document)
  const shown = keepOnlyShown(document, chosen)
  if (dropTags(document, chosen, shown, gone)) lose('tags')
  dropLayers(document, shown, gone)
  dropWhatNothingRefersTo(document, (ref) => gone.has(ref))
  keepOnlyFontsInUse(document)
}
