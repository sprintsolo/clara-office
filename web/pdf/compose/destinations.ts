import {
  PDFArray,
  PDFDict,
  PDFHexString,
  PDFName,
  PDFNumber,
  PDFRef,
  type PDFDocument,
  type PDFObject,
} from 'pdf-lib'
import {
  at,
  dictAt,
  dictsIn,
  entriesOf,
  isPlainText,
  isText,
  isWideText,
  meaningOf,
  name,
  ownDictAt,
  setNames,
  textAt,
  withEnding,
  type Refs,
  type Text,
} from './objects'

type Name = PDFName | Text
/** PDF 1.1 has names, later versions have texts, and programs look in both. */
type NamedDestinations = Map<string, { key: Name; value: PDFObject }>
export type Destinations = {
  named: NamedDestinations
  pageOf(destination: PDFObject | undefined): PDFRef | undefined
}

const isName = (object: unknown): object is Name => object instanceof PDFName || isText(object)
const isGoTo = (dict: PDFDict) => at(dict, 'S') === name('GoTo')
const keyInto = (dict: PDFDict): 'Dest' | 'D' | undefined =>
  isGoTo(dict) ? 'D' : dict.has(name('Dest')) ? 'Dest' : undefined

const listOf = (destination: PDFObject | undefined): PDFArray | undefined => {
  const list = destination instanceof PDFDict ? at(destination, 'D') : destination
  return list instanceof PDFArray ? list : undefined
}

export function destinationsOf(document: PDFDocument, pages: readonly PDFRef[]): Destinations {
  const { catalog, context } = document
  const named: NamedDestinations = new Map()
  for (const [key, value] of [
    ...(dictAt(catalog, 'Dests')?.entries() ?? []),
    ...entriesOf(dictAt(dictAt(catalog, 'Names'), 'Dests'), 'Names'),
  ])
    if (isName(key)) named.set(meaningOf(key), { key, value })

  const pageOf = (destination: PDFObject | undefined): PDFRef | undefined => {
    const written = context.lookup(destination)
    const value = isName(written) ? context.lookup(named.get(meaningOf(written))?.value) : written
    const page = listOf(value)?.asArray()[0]
    return page instanceof PDFRef ? page : undefined
  }

  const pinToPage = (destination: PDFObject | undefined) => {
    const list = listOf(context.lookup(destination))
    const page = list?.asArray()[0]
    const ref = page instanceof PDFNumber && pages[page.asNumber()]
    if (ref) list!.set(0, ref)
  }
  for (const { value } of named.values()) pinToPage(value)
  pinToPage(catalog.get(name('OpenAction')))
  for (const dict of dictsIn(document)) {
    const key = keyInto(dict)
    if (key) pinToPage(dict.get(name(key)))
  }
  return { named, pageOf }
}

export function writeDestinations({ catalog, context }: PDFDocument, named: NamedDestinations) {
  const old = context.obj({})
  for (const { key, value } of named.values()) if (key instanceof PDFName) old.set(key, value)
  if (old.keys().length) catalog.set(name('Dests'), old)
  else catalog.delete(name('Dests'))
  const texts = [...named.values()].flatMap(({ key, value }): [Text, PDFObject][] =>
    key instanceof PDFName ? [] : [[key, value]],
  )
  if (texts.length || catalog.has(name('Names')))
    setNames(ownDictAt(catalog, 'Names'), 'Dests', texts)
}

export const hasPlainNames = ({ named }: Destinations): boolean =>
  [...named.values()].every(({ key }) => !isText(key) || !isWideText(key) || isPlainText(key))

/** Programs look through the names in the order of their texts, which needs one way of writing for all of them. */
export function rewriteDestinationNames(
  document: PDFDocument,
  { named }: Destinations,
  isTaken: (meaning: string) => boolean,
  isAllPlain: boolean,
): { before: string; after: string }[] {
  const written = (key: Name, ending = ''): Name =>
    key instanceof PDFName ? name(key.decodeText() + ending) : withEnding(key, ending, isAllPlain)
  const isUsed = (key: Name) => isTaken(meaningOf(key)) || named.has(meaningOf(key))
  const renamed: { before: string; after: string }[] = []
  const now = new Map<string, Name>()
  for (const [meaning, { key, value }] of [...named]) {
    let after = written(key)
    if (isTaken(meaning)) {
      for (let number = 2; isUsed(after); number++) after = written(key, `_${number}`)
      renamed.push({ before: key.decodeText(), after: after.decodeText() })
      named.delete(meaning)
    }
    now.set(meaning, after)
    named.set(meaningOf(after), { key: after, value })
  }
  for (const dict of dictsIn(document)) {
    const key = keyInto(dict)
    const used = key && at(dict, key)
    const after = isName(used) && now.get(meaningOf(used))
    if (after) dict.set(name(key!), after)
  }
  return renamed
}

/** A file can say in one place where its short addresses begin (ISO 32000-2, 12.6.4.8). */
export function completeAddresses(document: PDFDocument): void {
  const start = textAt(dictAt(document.catalog, 'URI'), 'Base')
  if (!start) return
  for (const action of dictsIn(document)) {
    const address = textAt(action, 'URI')
    if (at(action, 'S') !== name('URI') || address === undefined) continue
    if (!URL.canParse(address, start)) continue
    const { href } = new URL(address, start)
    action.set(name('URI'), PDFHexString.of(Buffer.from(href).toString('hex')))
  }
}

export function dropActions(
  document: PDFDocument,
  isDropped: (action: PDFDict) => boolean,
): Set<PDFDict> {
  const { context } = document
  const goes = (entry: PDFObject) => {
    const action = context.lookup(entry)
    return action instanceof PDFDict && at(action, 'S') instanceof PDFName && isDropped(action)
  }
  const had = new Set<PDFDict>()
  for (const dict of dictsIn(document))
    for (const [key, entry] of dict.entries()) {
      const following = key === name('Next') && context.lookup(entry)
      if (following instanceof PDFArray) {
        const kept = following.asArray().filter((action) => !goes(action))
        if (kept.length === following.size()) continue
        dict.set(key, context.obj(kept))
      } else if (goes(entry)) dict.delete(key)
      else continue
      had.add(dict)
    }
  return had
}

export function dropWaysTo(
  document: PDFDocument,
  { named, pageOf }: Destinations,
  gone: Refs,
): Set<PDFDict> {
  const isGone = (destination: PDFObject | undefined) => {
    const page = pageOf(destination)
    return page !== undefined && gone.has(page)
  }
  const had = dropActions(document, (action) => isGoTo(action) && isGone(action.get(name('D'))))
  for (const dict of dictsIn(document))
    if (keyInto(dict) === 'Dest' && isGone(dict.get(name('Dest')))) {
      dict.delete(name('Dest'))
      had.add(dict)
    }
  for (const [key, { value }] of [...named]) if (isGone(value)) named.delete(key)
  if (isGone(document.catalog.get(name('OpenAction')))) document.catalog.delete(name('OpenAction'))
  return had
}
