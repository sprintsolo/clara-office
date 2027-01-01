import { PDFArray, PDFStream, type PDFDocument, type PDFObject } from 'pdf-lib'
import { dictAt, dictOf, name } from '../compose/objects'
import { LeftoverError, type Area, type RedactedPlace } from './area'
import { annotationsOf, knownPlacesIn } from './file-places'
import { meet } from './rects'
import { isPicture } from './said'

export type Picture = Uint8Array

const LOOKS = name('AP')

const isSame = (one: Picture, other: Picture) =>
  one.length === other.length && Buffer.compare(one, other) === 0

function reaches(start: PDFObject | undefined, wanted: ReadonlySet<PDFObject>): boolean {
  const seen = new Set<PDFObject>()
  const left = start ? [start] : []
  while (left.length > 0) {
    const next = left.pop()!
    if (wanted.has(next)) return true
    if (seen.has(next)) continue
    seen.add(next)
    const dict = dictOf(next)
    if (dict) left.push(...dict.keys().flatMap((key) => dict.lookup(key) ?? []))
    if (next instanceof PDFArray)
      left.push(...next.asArray().flatMap((_, index) => next.lookup(index) ?? []))
  }
  return false
}

/** PDFium paints into a picture itself, wherever else the file shows it. */
export function refuseSharedPictures(
  pictures: readonly PDFStream[],
  document: PDFDocument,
  areas: readonly Area[],
): void {
  const wanted = new Set<PDFObject>(pictures)
  const known = knownPlacesIn(document)
  const inComments = annotationsOf(document).flatMap(({ dict, page, rect }) => {
    const isCovered = areas.some((area) => area.page === page && meet(area.rect, rect))
    return !isCovered && reaches(dict.lookup(LOOKS), wanted) ? (known.get(dict) ?? []) : []
  })
  const behindShapes = document.getPages().flatMap(({ node }, page) => {
    const behind = ['Pattern', 'ExtGState'].map((kind) => dictAt(node.Resources(), kind))
    return behind.some((list) => reaches(list, wanted)) ? { page } : []
  })
  const places = [...inComments, ...behindShapes]
  if (places.length)
    throw new LeftoverError(
      'An area covers a picture that the file shows in more than one place, and nothing of it can be taken out',
      places,
    )
}

export function copiesOf(
  pictures: readonly Picture[],
  document: PDFDocument,
  drawnInAreas: readonly PDFStream[],
): RedactedPlace[] | undefined {
  const { context } = document
  const copies = new Set<PDFObject>(
    context.enumerateIndirectObjects().flatMap(([, object]) => {
      if (!(object instanceof PDFStream) || !isPicture(object)) return []
      const isCopy = pictures.some((picture) => isSame(picture, object.getContents()))
      return isCopy && !drawnInAreas.includes(object) ? object : []
    }),
  )
  if (!copies.size) return undefined
  const known = knownPlacesIn(document)
  return [
    ...annotationsOf(document).flatMap(({ dict }) =>
      reaches(dict.lookup(LOOKS), copies) ? (known.get(dict) ?? []) : [],
    ),
    ...document
      .getPages()
      .flatMap(({ node }, page) => (reaches(node.Resources(), copies) ? { page } : [])),
  ]
}
