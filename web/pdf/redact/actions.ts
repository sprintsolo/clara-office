import { PDFArray, PDFDict, PDFName, PDFStream, type PDFDocument, type PDFObject } from 'pdf-lib'
import { at, dictAt, dictOf, entriesOf, isText, name } from '../compose/objects'
import { dropActions } from '../compose/destinations'
import { unpacked } from './content'
import { drop } from './drop'
import { annotationsOf, isKind } from './file-places'
import type { Finder } from './finder'
import { readingsOf } from './text-bytes'

const LEADS_OUT = new Set(
  (
    'URI JavaScript Launch GoToR GoToE GoToDp SubmitForm ImportData Rendition Sound Movie Thread Named ' +
    'RichMediaExecute'
  )
    .split(' ')
    .map(name),
)
const NOT_ITS_OWN = new Set(['Next', 'AN', 'P', 'Parent', 'TA', 'Fields', 'S', 'Type'].map(name))

function* textsUnder(object: PDFObject | undefined): Generator<string> {
  const seen = new Set<PDFObject>()
  const left = [object]
  while (left.length > 0) {
    const next = left.pop()
    if (!next || seen.has(next)) continue
    seen.add(next)
    if (isText(next) || next instanceof PDFName) yield* readingsOf(next.asBytes())
    if (next instanceof PDFStream && !dictOf(next)?.has(name('Subtype')))
      yield* readingsOf(unpacked(next))
    const dict = dictOf(next)
    if (dict)
      for (const [key] of dict.entries()) if (!NOT_ITS_OWN.has(key)) left.push(dict.lookup(key))
    if (next instanceof PDFArray) left.push(...next.asArray().map((_, index) => next.lookup(index)))
  }
}

export function dropActionsWith(document: PDFDocument, finder: Finder): Set<PDFDict> {
  const { catalog, context } = document
  const isDropped = (action: PDFDict) => {
    const kind = at(action, 'S')
    if (!(kind instanceof PDFName) || !LEADS_OUT.has(kind)) return false
    return [...textsUnder(action)].some((text) => finder.isIn(text))
  }
  const scripts = entriesOf(dictAt(dictAt(catalog, 'Names'), 'JavaScript'), 'Names')
  drop(
    document,
    scripts.flatMap(([, value]) => {
      const action = context.lookup(value)
      return action instanceof PDFDict && isDropped(action) ? value : []
    }),
  )
  const had = dropActions(document, isDropped)
  const leadsNowhere = (link: PDFDict) => !link.has(name('A')) && !link.has(name('Dest'))
  drop(
    document,
    annotationsOf(document).flatMap(({ dict, written }) =>
      had.has(dict) && isKind(dict, 'Link') && leadsNowhere(dict) ? written : [],
    ),
  )
  return had
}
