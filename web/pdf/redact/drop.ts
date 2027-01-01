import { PDFArray, PDFDict, PDFRef, type PDFDocument, type PDFObject } from 'pdf-lib'
import {
  arrayAt,
  at,
  cutReferencesTo,
  dictAt,
  dictOf,
  dictsIn,
  entriesOf,
  keepOnly,
  name,
  setItems,
  setNames,
} from '../compose/objects'
import { dropFields } from '../compose/form'
import { dropWhatNothingRefersTo } from '../unreferenced'
import { annotationsOf, isKind } from './file-places'

const partsOf = (element: PDFDict): PDFObject[] => {
  const parts = element.get(name('K'))
  const list = element.context.lookup(parts)
  return list instanceof PDFArray ? list.asArray() : parts ? [parts] : []
}

export function drop(document: PDFDocument, wanted: Iterable<PDFObject>): void {
  const { context, catalog } = document
  const gone = new Set<PDFObject>(wanted)
  for (const each of [...gone]) gone.add(context.lookup(each) ?? each)
  const stays = (item: PDFObject | undefined) => !item || !gone.has(context.lookup(item) ?? item)
  if (!gone.size) return

  const widgets = new Set([...gone].filter((each) => each instanceof PDFRef))
  dropFields(document, widgets, new Set())
  for (const field of widgets) gone.add(field).add(context.lookup(field) ?? field)
  const names = dictAt(catalog, 'Names')
  if (names)
    for (const kind of ['EmbeddedFiles', 'JavaScript']) {
      const entries = entriesOf(dictAt(names, kind), 'Names')
      const left = entries.filter(([, value]) => stays(value))
      if (left.length < entries.length) setNames(names, kind, left)
    }
  for (const dict of dictsIn(document)) {
    for (const key of ['Annots', 'AF']) {
      const list = arrayAt(dict, key)
      if (!list) continue
      keepOnly(list, stays)
      if (!list.size()) dict.delete(name(key))
    }
    const parts = partsOf(dict)
    const left = parts.filter(
      (part) => stays(part) && stays(dictOf(context.lookup(part))?.get(name('Obj'))),
    )
    if (left.length < parts.length) setItems(dict, 'K', left)
  }
  cutReferencesTo(document, gone)
}

export function dropPrivateData(document: PDFDocument): void {
  for (const dict of dictsIn(document)) dict.delete(name('PieceInfo'))
}

export function dropSmallPictures(document: PDFDocument, pages: ReadonlySet<number>): void {
  document.getPages().forEach(({ node }, page) => {
    if (pages.has(page)) node.delete(name('Thumb'))
  })
}

export function dropTagsOfGoneForms(document: PDFDocument): void {
  const { context } = document
  const FORM = name('Stm')
  const tags = [...dictsIn(document)].flatMap((tag) => {
    const form = tag.get(FORM)
    return at(tag, 'Type') === name('MCR') && form ? { tag, form } : []
  })
  for (const { tag } of tags) tag.delete(FORM)
  dropWhatNothingRefersTo(document)
  for (const { tag, form } of tags) if (context.lookup(form)) tag.set(FORM, form)
  drop(
    document,
    tags.flatMap(({ tag }) => (tag.has(FORM) ? [] : tag)),
  )
}

export function dropLeftComments(document: PDFDocument): void {
  const { context } = document
  const onPages = annotationsOf(document)
  const all = new Set(onPages.map(({ dict }) => dict))
  const isComment = (dict: PDFDict | undefined): dict is PDFDict =>
    !!dict && dict.has(name('Rect')) && dict.has(name('Subtype')) && !isKind(dict, 'Widget')
  const gone = new Set<PDFObject>()
  for (const [ref, object] of context.enumerateIndirectObjects()) {
    const dict = dictOf(object)
    if (isComment(dict) && !all.has(dict)) gone.add(ref).add(dict)
  }
  dropComments(document, gone)
}

export function dropComments(document: PDFDocument, wanted: Iterable<PDFObject>): void {
  const { context } = document
  const onPages = annotationsOf(document)
  const gone = new Set(wanted)
  for (const each of [...gone]) gone.add(context.lookup(each) ?? each)
  for (let count = -1; count < gone.size;) {
    count = gone.size
    for (const { dict, written } of onPages) {
      const above = [at(dict, 'IRT'), isKind(dict, 'Popup') ? at(dict, 'Parent') : undefined]
      if (above.some((each) => each && gone.has(each))) gone.add(written).add(dict)
    }
  }
  drop(document, gone)
}
