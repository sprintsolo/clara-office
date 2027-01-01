import { PDFRef, type PDFDict, type PDFDocument, type PDFObject } from 'pdf-lib'
import { destinationsOf, dropWaysTo, writeDestinations } from '../compose/destinations'
import { dropFields } from '../compose/form'
import { cutReferencesTo, dictAt, dictOf, entriesOf, itemsAt, name } from '../compose/objects'
import { keepInheritedOn, pageAt, pagesOutside } from '../compose/pages'
import { keepOnlyShown } from '../compose/shown'
import { dropTags } from '../compose/tags'
import { drop } from './drop'
import { annotationsOf, isKind, knownPlacesIn } from './file-places'
import type { Changed } from './scrub'

/** The pages that a script can add to the others (ISO 32000-2, 12.7.7). */
const templatesOf = ({ catalog }: PDFDocument): PDFDict[] =>
  ['Pages', 'Templates'].flatMap((kind) =>
    entriesOf(dictAt(dictAt(catalog, 'Names'), kind), 'Names').flatMap(
      ([, value]) => dictOf(catalog.context.lookup(value)) ?? [],
    ),
  )

const listedIn = (document: PDFDocument) => document.getPages().map(({ ref }) => ref)

export function pagesOutsideOf(document: PDFDocument): PDFRef[] {
  const templates = new Set(templatesOf(document))
  return pagesOutside(document, listedIn(document)).filter(
    (ref) => !templates.has(pageAt(document, ref)),
  )
}

export function dropPagesOutside(document: PDFDocument): Changed[] {
  const outside = pagesOutsideOf(document)
  if (!outside.length) return []
  const pages = listedIn(document)
  const known = knownPlacesIn(document)
  const staying = new Set<PDFObject>(annotationsOf(document).map(({ written }) => written))
  const gone = new Set(outside)
  for (const page of outside)
    for (const annotation of itemsAt(pageAt(document, page), 'Annots'))
      if (annotation instanceof PDFRef && !staying.has(annotation)) gone.add(annotation)

  const destinations = destinationsOf(document, pages)
  const led = dropWaysTo(document, destinations, gone)
  writeDestinations(document, destinations.named)
  drop(
    document,
    annotationsOf(document).flatMap(({ dict, written }) =>
      led.has(dict) && isKind(dict, 'Link') && !dict.has(name('A')) ? written : [],
    ),
  )
  dropFields(document, gone, staying)
  keepInheritedOn(document, pages)
  dropTags(document, new Set(pages), keepOnlyShown(document, pages), gone)
  cutReferencesTo(document, gone)
  const after = knownPlacesIn(document)
  return Array.from(led).flatMap((dict) => {
    const before = known.get(dict)
    return before ? { before, after: after.get(dict) ?? null } : []
  })
}
