import {
  PDFDocument,
  PDFNumber,
  PDFPageLeaf,
  PDFPageTree,
  type PDFDict,
  type PDFRef,
} from 'pdf-lib'
import { destinationsOf, type Destinations } from './destinations'
import { labelsOf, type Label } from './labels'
import { itemsAt } from './objects'
import { readOutline, type Bookmark } from './outline'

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

/** One of the files that a new one is made of, and what is chosen of it. */
export type Source = {
  document: PDFDocument
  /** Every page of the file, in its order. */
  pages: readonly PDFRef[]
  chosen: ReadonlySet<PDFRef>
  /** What goes with the pages that are not chosen. */
  gone: Set<PDFRef>
  destinations: Destinations
  bookmarks: readonly Bookmark[]
  labels: readonly Label[] | undefined
  lose(what: LostPart, places?: readonly LostPlace[]): void
}

export const rectOf = (annotation: PDFDict): number[] =>
  itemsAt(annotation, 'Rect').flatMap((side) => (side instanceof PDFNumber ? side.asNumber() : []))

/** A file can have one page in two places. Each of them is a page of its own here. */
function pagesOf({ catalog, context }: PDFDocument): PDFRef[] {
  const pages = new Set<PDFRef>()
  catalog.Pages().traverse((node, ref) => {
    if (node instanceof PDFPageTree) return
    if (!(node instanceof PDFPageLeaf)) throw new Error('A page of the file can not be read.')
    pages.add(pages.has(ref) ? context.register(node.clone()) : ref)
  })
  return [...pages]
}

export async function openSource(
  bytes: Uint8Array,
  picked: ReadonlySet<number>,
  lose: Source['lose'],
): Promise<Source> {
  const document = await PDFDocument.load(bytes, { updateMetadata: false, parseSpeed: Infinity })
  const pages = pagesOf(document)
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
