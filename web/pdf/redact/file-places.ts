import {
  PDFArray,
  PDFDict,
  PDFName,
  PDFNumber,
  PDFPageLeaf,
  type PDFDocument,
  type PDFObject,
} from 'pdf-lib'
import {
  at,
  dictAt,
  dictOf,
  entriesOf,
  itemsAt,
  name,
  textAt,
  withParents,
} from '../compose/objects'
import { formOf } from '../compose/form'
import type { Area, RedactedPlace } from './area'
import type { Place } from './said'

export type Annotation = { dict: PDFDict; page: number; rect: Area['rect']; written: PDFObject }

export const numbersAt = (dict: PDFDict, key: string): number[] =>
  itemsAt(dict, key).flatMap((item) => {
    const number = dict.context.lookup(item)
    return number instanceof PDFNumber ? number.asNumber() : []
  })

export const annotationsOf = (document: PDFDocument): Annotation[] =>
  document.getPages().flatMap(({ node }, page) =>
    itemsAt(node, 'Annots').flatMap((written) => {
      const dict = dictOf(document.context.lookup(written))
      if (!dict) return []
      const [a = 0, b = 0, c = 0, d = 0] = numbersAt(dict, 'Rect')
      const rect = [Math.min(a, c), Math.min(b, d), Math.max(a, c), Math.max(b, d)] as const
      return { dict, page, rect, written }
    }),
  )

export const isKind = (annotation: PDFDict, kind: string) =>
  at(annotation, 'Subtype') === name(kind)

const fieldNameOf = (field: PDFDict): string =>
  withParents(field)
    .flatMap((each) => textAt(each, 'T') ?? [])
    .reverse()
    .join('.')

export function fieldsOf(document: PDFDocument): PDFDict[] {
  const seen = new Set<PDFDict>()
  const under = (item: PDFObject): PDFDict[] => {
    const field = dictOf(document.context.lookup(item))
    if (!field || seen.has(field)) return []
    seen.add(field)
    return [field, ...itemsAt(field, 'Kids').flatMap(under)]
  }
  return itemsAt(formOf(document), 'Fields').flatMap(under)
}

function bookmarksOf({ catalog }: PDFDocument): [PDFDict, readonly number[]][] {
  const seen = new Set<PDFDict>()
  const under = (parent: PDFDict | undefined, way: readonly number[]) => {
    const found: [PDFDict, readonly number[]][] = []
    let entry = dictAt(parent, 'First')
    for (let index = 0; entry && !seen.has(entry); index++) {
      seen.add(entry)
      found.push([entry, [...way, index]], ...under(entry, [...way, index]))
      entry = dictAt(entry, 'Next')
    }
    return found
  }
  return under(dictAt(catalog, 'Outlines'), [])
}

export const nameOfFile = (file: PDFDict) => textAt(file, 'UF') ?? textAt(file, 'F') ?? ''

export function knownPlacesIn(document: PDFDocument): Map<PDFDict, RedactedPlace> {
  const places = new Map<PDFDict, RedactedPlace>()
  for (const { dict, page, rect } of annotationsOf(document))
    if (isKind(dict, 'Widget')) places.set(dict, { field: fieldNameOf(dict) })
    else if (!isKind(dict, 'Popup')) places.set(dict, { page, rect })
  for (const field of fieldsOf(document)) places.set(field, { field: fieldNameOf(field) })
  for (const [dict, bookmark] of bookmarksOf(document)) places.set(dict, { bookmark })
  const files = entriesOf(dictAt(dictAt(document.catalog, 'Names'), 'EmbeddedFiles'), 'Names')
  for (const [, value] of files) {
    const file = dictOf(document.context.lookup(value))
    if (file) places.set(file, { attachment: nameOfFile(file) })
  }
  return places
}

const LEADS_ELSEWHERE = new Set(
  ['P', 'Parent', 'Popup', 'IRT', 'Dest', 'AP', 'OC', 'Kids', 'StructParent'].map(name),
)

/** Each of the known parts of the file that a dictionary belongs to. */
export function ownersIn(
  document: PDFDocument,
  known: ReadonlyMap<PDFDict, RedactedPlace>,
): Map<PDFDict, PDFDict[]> {
  const owners = new Map<PDFDict, PDFDict[]>()
  const isOther = (dict: PDFDict) => known.has(dict) && !('attachment' in known.get(dict)!)
  for (const owner of known.keys()) {
    const seen = new Set<PDFObject>()
    const left: PDFObject[] = [owner]
    while (left.length > 0) {
      const next = left.pop()!
      const dict = dictOf(next)
      if (seen.has(next) || next instanceof PDFPageLeaf) continue
      if (dict && dict !== owner && isOther(dict)) continue
      seen.add(next)
      const its = dict && owners.get(dict)
      if (its) its.push(owner)
      else if (dict) owners.set(dict, [owner])
      const parts = dict
        ? dict.entries().flatMap(([key, value]) => (LEADS_ELSEWHERE.has(key) ? [] : value))
        : next instanceof PDFArray
          ? next.asArray()
          : []
      left.push(...parts.flatMap((part) => document.context.lookup(part) ?? []))
    }
  }
  return owners
}

const LEADS_BACK = ['Parent', 'P'].map(name)

export function pagesThatUse(
  document: PDFDocument,
  parts: ReadonlySet<PDFObject>,
): { page: number }[] {
  const usesOne = (page: PDFPageLeaf) => {
    const seen = new Set<PDFObject>()
    const left: PDFObject[] = [page]
    while (left.length > 0) {
      const next = document.context.lookup(left.pop())
      if (!next || seen.has(next) || (next instanceof PDFPageLeaf && next !== page)) continue
      if (parts.has(next)) return true
      seen.add(next)
      if (next instanceof PDFArray) left.push(...next.asArray())
      for (const [key, value] of dictOf(next)?.entries() ?? [])
        if (!LEADS_BACK.includes(key)) left.push(value)
    }
    return false
  }
  return document.getPages().flatMap(({ node }, page) => (usesOne(node) ? { page } : []))
}

export function placeFinderOf(document: PDFDocument): (place: Place) => RedactedPlace[] {
  const known = knownPlacesIn(document)
  const owners = ownersIn(document, known)
  const properties = propertiesOf(document)
  return ({ dict, at }) => {
    const places = owners.get(dict)?.map((owner) => known.get(owner)!)
    if (places) return places
    if (dict === properties && at instanceof PDFName) return [{ property: at.decodeText() }]
    return pagesThatUse(document, new Set([dict]))
  }
}

export const propertiesOf = ({ context }: PDFDocument): PDFDict | undefined => {
  const info = context.lookup(context.trailerInfo.Info)
  return info instanceof PDFDict ? info : undefined
}
