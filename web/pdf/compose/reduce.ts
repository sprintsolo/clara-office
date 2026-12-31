import { decodePDFRawStream, PDFDict, PDFRawStream, PDFRef, type PDFDocument } from 'pdf-lib'
import { dropWhatNothingRefersTo } from '../unreferenced'
import { dropActions, dropWaysTo, writeDestinations } from './destinations'
import { dropFields, keepOnlyFontsInUse } from './form'
import { dropLayers } from './layers'
import { at, dictAt, dictOf, itemsAt, name } from './objects'
import { rectOf, type LostPlace, type Source } from './source'
import { keepOnlyShown } from './shown'
import { dropTags } from './tags'

const pageAt = ({ context }: PDFDocument, ref: PDFRef) => context.lookup(ref, PDFDict)
const annotationsOf = (document: PDFDocument, page: PDFRef) =>
  itemsAt(pageAt(document, page), 'Annots')

const INHERITED = ['Resources', 'MediaBox', 'CropBox', 'Rotate'].map(name)

/** A page takes these from the tree of pages, which is written again. */
export function keepInheritedOn({ document, chosen }: Source): void {
  for (const ref of chosen) {
    const page = pageAt(document, ref)
    const seen = new Set([page])
    for (let above = dictAt(page, 'Parent'); above; above = dictAt(above, 'Parent')) {
      if (seen.has(above)) break
      seen.add(above)
      for (const key of INHERITED) {
        const value = above.get(key)
        if (value && !page.has(key)) page.set(key, value)
      }
    }
  }
}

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

/** A program keeps its own copy of what it made here, and the pages of a site that it took. */
function dropApplicationData({ document, chosen, lose }: Source): void {
  const { catalog } = document
  const owners = [catalog, ...Array.from(chosen, (page) => pageAt(document, page))]
  const had = owners.map((owner) => owner.delete(name('PieceInfo'))).includes(true)
  for (const key of ['IDS', 'URLS']) dictAt(catalog, 'Names')?.delete(name(key))
  if (had) lose('applicationData')
}

const SMALL_PICTURES = /<(\w+):Thumbnails\b[^>]*>.*?<\/\1:Thumbnails>/gs

/** The metadata can have a picture of the first page. */
function dropPictureInMetadata({ catalog, context }: PDFDocument): void {
  const metadata = at(catalog, 'Metadata')
  if (!(metadata instanceof PDFRawStream)) return
  const packet = new TextDecoder().decode(decodePDFRawStream(metadata).decode())
  const without = packet.replace(SMALL_PICTURES, '')
  if (without === packet) return
  const stream = context.stream(new TextEncoder().encode(without), {
    Type: 'Metadata',
    Subtype: 'XML',
  })
  catalog.set(name('Metadata'), context.register(stream))
}

/** Leaves only what belongs to the chosen pages or to the whole file. */
export function reduce(source: Source): void {
  const { document, chosen, gone, destinations, lose } = source
  const { catalog } = document
  if (!gone.size) return
  const staying = new Set(Array.from(chosen, (page) => annotationsOf(document, page)).flat())
  for (const page of [...gone])
    for (const annotation of annotationsOf(document, page))
      if (annotation instanceof PDFRef && !staying.has(annotation)) gone.add(annotation)

  const lostLinks = lookForLostLinks(source, dropWaysTo(document, destinations, gone))
  if (lostLinks.length) lose('links', lostLinks)
  writeDestinations(document, destinations.named)
  dropArticles(source)
  dropFields(document, gone)
  dropTags(document, chosen, gone)
  dropApplicationData(source)
  dropPictureInMetadata(document)
  const names = dictAt(catalog, 'Names')
  names?.delete(name('Pages'))
  if (names?.delete(name('Templates'))) lose('templates')
  dropLayers(document, keepOnlyShown(document, chosen), gone)
  dropWhatNothingRefersTo(document, (ref) => gone.has(ref))
  keepOnlyFontsInUse(document)
}
