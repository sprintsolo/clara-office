import { PDFDocument, PDFNumber, type PDFDict, type PDFRef } from 'pdf-lib'
import { destinationsOf, type Destinations } from './destinations'
import { labelsOf, type Label } from './labels'
import { itemsAt } from './objects'
import { readOutline, type Bookmark } from './outline'
import { separatePagesOf } from './pages'

export type LostPart =
  | 'links'
  | 'scripts'
  | 'tags'
  | 'xfa'
  | 'articles'
  | 'templates'
  | 'applicationData'
  | 'colorProfile'
  | 'looksOfFields'
export type LostPlace = { page: number; rect?: readonly number[] }

export type Source = {
  document: PDFDocument
  pages: readonly PDFRef[]
  chosen: ReadonlySet<PDFRef>
  gone: Set<PDFRef>
  destinations: Destinations
  bookmarks: readonly Bookmark[]
  labels: readonly Label[] | undefined
  lose(what: LostPart, places?: readonly LostPlace[]): void
}

export const rectOf = (annotation: PDFDict): number[] =>
  itemsAt(annotation, 'Rect').flatMap((side) => (side instanceof PDFNumber ? side.asNumber() : []))

export async function openSource(
  bytes: Uint8Array,
  picked: ReadonlySet<number>,
  lose: Source['lose'],
): Promise<Source> {
  const document = await PDFDocument.load(bytes, { updateMetadata: false, parseSpeed: Infinity })
  const pages = separatePagesOf(document)
  const missing = [...picked].find((page) => !pages[page])
  if (missing !== undefined) throw new RangeError(`The file has no page ${missing}.`)
  const chosen = new Set(Array.from(picked, (page) => pages[page]!))
  const destinations = destinationsOf(document, pages)
  return {
    document,
    pages,
    chosen,
    gone: new Set(pages.filter((page) => !chosen.has(page))),
    destinations,
    bookmarks: readOutline(document, destinations),
    labels: labelsOf(document, pages.length),
    lose,
  }
}
