import { PDFArray, PDFDict, PDFNull, PDFRef, type PDFDocument, type PDFObject } from 'pdf-lib'
import {
  arrayAt,
  at,
  dictAt,
  dictOf,
  dictsIn,
  entriesOf,
  name,
  setNames,
  type Refs,
} from './objects'

const TREE = 'StructTreeRoot'
const TITLE = name('T')
const SPOKEN = ['Alt', 'ActualText', 'E'].map(name)

type Stays = 'yes' | 'partly' | 'no' | 'empty'
const together = (parts: readonly Stays[]): Stays => {
  const has = (one: Stays) => parts.includes(one)
  if (has('partly') || (has('yes') && has('no'))) return 'partly'
  return has('yes') ? 'yes' : has('no') ? 'no' : 'empty'
}

export const partsOf = (parent: PDFDict): PDFObject[] => {
  const parts = parent.get(name('K'))
  const list = parent.context.lookup(parts)
  return list instanceof PDFArray ? list.asArray() : parts ? [parts] : []
}

function keepOnlyLooksInUse(tree: PDFDict): void {
  const looks = dictAt(tree, 'ClassMap')
  if (!looks) return
  const used = new Set<PDFObject | undefined>()
  const seen = new Set<PDFDict>()
  const left = [tree]
  while (left.length > 0) {
    const element = left.pop()!
    if (seen.has(element)) continue
    seen.add(element)
    const look = at(element, 'C')
    for (const each of look instanceof PDFArray ? look.asArray() : [look]) used.add(each)
    left.push(...partsOf(element).flatMap((part) => dictOf(tree.context.lookup(part)) ?? []))
  }
  for (const look of looks.keys()) if (!used.has(look)) looks.delete(look)
}

/** Gives back whether words that a screen reader says are gone from the pages that stay. */
export function dropTags(
  { catalog, context }: PDFDocument,
  chosen: Refs,
  shown: Refs,
  gone: Set<PDFRef>,
): boolean {
  const tree = dictAt(catalog, TREE)
  if (!tree) return false
  let hasLostWords = false
  const seen = new Set<PDFObject>()

  const stays = (entry: PDFObject, pageAbove: PDFObject | undefined): Stays => {
    const part = context.lookup(entry)
    if (!(part instanceof PDFDict)) return part && pageAbove ? ofPage(pageAbove) : 'empty'
    if (seen.has(part)) return 'empty'
    seen.add(part)
    const page = part.get(name('Pg')) ?? pageAbove
    const object = part.get(name('Obj')) ?? part.get(name('Stm'))
    if (object instanceof PDFRef && !shown.has(object)) return 'no'
    if (object) return page ? ofPage(page) : 'yes'
    if (part.has(name('MCID'))) return page ? ofPage(page) : 'empty'
    return ofElement(entry, part, page)
  }
  const ofPage = (page: PDFObject): Stays => (chosen.has(page) ? 'yes' : 'no')

  const ofElement = (entry: PDFObject, element: PDFDict, page: PDFObject | undefined): Stays => {
    const parts = partsOf(element).map((part) => ({ part, stays: stays(part, page) }))
    const found = together(parts.map(({ stays }) => stays))
    const all = found === 'empty' && page ? ofPage(page) : found
    if (all === 'no') {
      if (entry instanceof PDFRef) gone.add(entry)
      return all
    }
    keepParts(element, parts)
    if (all === 'partly') {
      element.delete(TITLE)
      for (const key of SPOKEN) if (element.delete(key)) hasLostWords = true
    }
    return all
  }

  const keepParts = (parent: PDFDict, parts: readonly { part: PDFObject; stays: Stays }[]) => {
    const kept = parts.filter((each) => each.stays !== 'no')
    if (kept.length < parts.length) parent.set(name('K'), context.obj(kept.map(({ part }) => part)))
  }

  const parts = partsOf(tree).map((part) => ({ part, stays: stays(part, undefined) }))
  if (!parts.some((each) => each.stays !== 'no')) {
    catalog.delete(name(TREE))
    catalog.delete(name('MarkInfo'))
    return false
  }
  keepParts(tree, parts)

  keepOnlyLooksInUse(tree)

  const isGone = (element: PDFObject) => element instanceof PDFRef && gone.has(element)
  const byContent = entriesOf(dictAt(tree, 'ParentTree'), 'Nums').flatMap(([key, value]) => {
    const list = context.lookup(value)
    if (!(list instanceof PDFArray)) return isGone(value) ? [] : [key, value]
    const elements = list.asArray().map((element) => (isGone(element) ? PDFNull : element))
    return elements.every((element) => element === PDFNull) ? [] : [key, context.obj(elements)]
  })
  tree.set(name('ParentTree'), context.obj({ Nums: byContent }))
  const byId = entriesOf(dictAt(tree, 'IDTree'), 'Names').filter(([, element]) => !isGone(element))
  setNames(tree, 'IDTree', byId)
  return hasLostWords
}

/** Its tags would be numbered like those of the file that it is added to. */
export function forgetTags(document: PDFDocument): boolean {
  for (const dict of dictsIn(document)) {
    for (const key of ['StructParents', 'StructParent']) dict.delete(name(key))
    if (dict.has(name('Title'))) dict.delete(name('SE'))
    if (at(dict, 'S') === name('GoTo')) dict.delete(name('SD'))
  }
  const tree = dictAt(document.catalog, TREE)
  return arrayAt(tree, 'K') !== undefined || dictAt(tree, 'K') !== undefined
}
