import { PDFArray, PDFDict, PDFNull, PDFRef, type PDFDocument, type PDFObject } from 'pdf-lib'
import { arrayAt, dictAt, dictsIn, entriesOf, name, setNames, type Refs } from './objects'

const TREE = 'StructTreeRoot'
/** What a program reads out for an element. It can say more than what is left of the element. */
const SAID = ['Alt', 'ActualText', 'E', 'T'].map(name)

type Stays = 'yes' | 'partly' | 'no' | 'empty'
const together = (parts: readonly Stays[]): Stays => {
  const has = (one: Stays) => parts.includes(one)
  if (has('partly') || (has('yes') && has('no'))) return 'partly'
  return has('yes') ? 'yes' : has('no') ? 'no' : 'empty'
}

/** Forgets what the pages that are gone say to a screen reader (ISO 32000-2, 14.7). */
export function dropTags({ catalog, context }: PDFDocument, chosen: Refs, gone: Set<PDFRef>): void {
  const tree = dictAt(catalog, TREE)
  if (!tree) return
  const seen = new Set<PDFObject>()

  const stays = (entry: PDFObject, pageAbove: PDFObject | undefined): Stays => {
    const part = context.lookup(entry)
    if (!(part instanceof PDFDict)) return part && pageAbove ? ofPage(pageAbove) : 'empty'
    if (seen.has(part)) return 'empty'
    seen.add(part)
    const page = part.get(name('Pg')) ?? pageAbove
    const object = part.get(name('Obj'))
    if (object instanceof PDFRef && gone.has(object)) return 'no'
    if (object) return page ? ofPage(page) : 'yes'
    if (part.has(name('MCID'))) return page ? ofPage(page) : 'empty'
    return ofElement(entry, part, page)
  }
  const ofPage = (page: PDFObject): Stays => (chosen.has(page) ? 'yes' : 'no')

  const ofElement = (entry: PDFObject, element: PDFDict, page: PDFObject | undefined): Stays => {
    const parts = partsOf(element).map((part) => ({ part, stays: stays(part, page) }))
    const found = together(parts.map(({ stays }) => stays))
    const saysSomething = SAID.some((key) => element.has(key))
    const all = found === 'empty' && saysSomething && page && !chosen.has(page) ? 'no' : found
    if (all === 'no') {
      if (entry instanceof PDFRef) gone.add(entry)
      return all
    }
    keepParts(element, parts)
    if (all === 'partly') for (const key of SAID) element.delete(key)
    return all
  }

  const partsOf = (parent: PDFDict): PDFObject[] => {
    const parts = parent.get(name('K'))
    const list = context.lookup(parts)
    return list instanceof PDFArray ? list.asArray() : parts ? [parts] : []
  }
  const keepParts = (parent: PDFDict, parts: readonly { part: PDFObject; stays: Stays }[]) => {
    const kept = parts.filter((each) => each.stays !== 'no')
    if (kept.length < parts.length) parent.set(name('K'), context.obj(kept.map(({ part }) => part)))
  }

  const parts = partsOf(tree).map((part) => ({ part, stays: stays(part, undefined) }))
  if (!parts.some((each) => each.stays !== 'no')) {
    catalog.delete(name(TREE))
    catalog.delete(name('MarkInfo'))
    return
  }
  keepParts(tree, parts)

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
}

/** Its tags would be numbered like those of the file that it is added to. */
export function forgetTags(document: PDFDocument): boolean {
  for (const dict of dictsIn(document))
    for (const key of ['StructParents', 'StructParent']) dict.delete(name(key))
  const tree = dictAt(document.catalog, TREE)
  return arrayAt(tree, 'K') !== undefined || dictAt(tree, 'K') !== undefined
}
