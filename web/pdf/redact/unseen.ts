import { PDFDict, PDFName, PDFPageLeaf, PDFStream, type PDFDocument, type PDFObject } from 'pdf-lib'
import { formOf } from '../compose/form'
import { dictAt, dictOf, dictsIn, name } from '../compose/objects'
import { readAsPages } from './as-pages'
import {
  contentOf,
  isContent,
  isContentText,
  operationsIn,
  usedIn,
  type Operation,
} from './content'
import { annotationsOf, fieldsOf } from './file-places'
import { lookSeenOf } from './looks'
import type { PageText } from './reading'
import type { Rect } from './rects'
import { contentAt, isPicture, kindOfStream, placesIn, type Place } from './said'
import { unreadPlaceIn } from './unread-letters'
import type { Words } from './words'

type Owner = PDFDict | PDFStream
type Content = { owner: Owner; resources: PDFDict | undefined }

type Look = {
  of?: PDFDict
  at?: { page: number; rect: Rect }
  isShown: boolean
  remove(): void
}
type Found = Content & {
  pages: Set<number>
  look?: Look
  place?: Place
}
export type Unseen = Omit<Found, keyof Content> & { text: PageText; hasFonts: boolean }

const drawsText = ({ operator, operands }: Operation): boolean =>
  operator === 'TJ'
    ? Array.isArray(operands.at(-1))
    : ['Tj', "'", '"'].includes(operator) && isContentText(operands.at(-1))

function partsOf(document: PDFDocument, { owner, resources }: Content) {
  const used = usedIn(document, contentOf(document, owner), resources)
  const at = (kind: string, key: PDFName) => dictAt(resources, kind)?.lookup(key)
  const all = (kind: string) => [...used.get(kind)!].map((key) => at(kind, key))
  const contents = (objects: (PDFObject | undefined)[]): Content[] =>
    objects.flatMap((object) =>
      object instanceof PDFStream && isContent(object)
        ? { owner: object, resources: dictAt(object.dict, 'Resources') ?? resources }
        : [],
    )
  return {
    drawn: contents(all('XObject')),
    behind: contents([
      ...all('Pattern'),
      ...all('ExtGState').map((state) => dictAt(dictOf(state), 'SMask')?.lookup(name('G'))),
    ]),
  }
}

function readerOfParts(document: PDFDocument) {
  const known = new Map<Owner, ReturnType<typeof partsOf>>()
  return (content: Content) => {
    const parts = known.get(content.owner) ?? partsOf(document, content)
    known.set(content.owner, parts)
    return parts
  }
}

function looksOf(dict: PDFDict, at?: Look['at'], shown?: PDFStream): Found[] {
  const looks = dictAt(dict, 'AP')
  const lookIn = (list: PDFDict, key: PDFName): Found[] => {
    const owner = list.lookup(key)
    if (owner instanceof PDFDict) return owner.keys().flatMap((state) => lookIn(owner, state))
    if (!(owner instanceof PDFStream) || isPicture(owner)) return []
    const remove = () => void list.delete(key)
    const resources = dictAt(owner.dict, 'Resources')
    const look = { of: dict, at, isShown: owner === shown, remove }
    return [{ owner, resources, pages: new Set(), look }]
  }
  return looks ? looks.keys().flatMap((key) => lookIn(looks, key)) : []
}

function contentsToRead(document: PDFDocument): Found[] {
  const partsIn = readerOfParts(document)
  const drawn = new Set<Owner>()
  const found = new Map<Owner, Found>()
  const follow = (start: Content, page: number | undefined) => {
    const seen = new Set<Owner>()
    const left = [start]
    while (left.length > 0) {
      const content = left.pop()!
      if (seen.has(content.owner)) continue
      seen.add(content.owner)
      drawn.add(content.owner)
      const parts = partsIn(content)
      left.push(...parts.drawn, ...parts.behind)
      for (const each of parts.behind) {
        const known = found.get(each.owner) ?? { ...each, pages: new Set() }
        found.set(each.owner, known)
        if (page !== undefined) known.pages.add(page)
      }
    }
  }
  const looks: Found[] = []
  document
    .getPages()
    .forEach(({ node }, page) => follow({ owner: node, resources: node.Resources() }, page))
  const onPages = new Set<PDFDict>()
  for (const annotation of annotationsOf(document)) {
    const { dict, page, rect } = annotation
    onPages.add(dict)
    looks.push(...looksOf(dict, { page, rect }, lookSeenOf(annotation)))
  }
  for (const field of fieldsOf(document)) if (!onPages.has(field)) looks.push(...looksOf(field))
  for (const each of looks) follow(each, each.look?.at?.page)
  const offered = looksOffered(document).filter(({ owner }) => !drawn.has(owner))
  for (const each of offered) follow(each, undefined)
  return [...looks, ...offered, ...found.values(), ...contentsAside(document, drawn)]
}

function looksOffered(document: PDFDocument): Found[] {
  const drawings = dictAt(dictAt(formOf(document), 'DR'), 'XObject')
  return (drawings?.keys() ?? []).flatMap((key) => {
    const owner = drawings!.lookup(key)
    if (!(owner instanceof PDFStream) || !isContent(owner) || isPicture(owner)) return []
    const remove = () => void drawings!.delete(key)
    return {
      owner,
      resources: dictAt(owner.dict, 'Resources'),
      pages: new Set(),
      look: { isShown: false, remove },
    }
  })
}

function contentsAside(document: PDFDocument, drawn: Set<Owner>): Found[] {
  const fontOf = new Map<PDFDict, PDFDict>()
  for (const dict of dictsIn(document)) {
    const glyphs = dictAt(dict, 'CharProcs')
    if (glyphs) fontOf.set(glyphs, dict)
  }
  const aside: Found[] = []
  for (const place of placesIn(document)) {
    const { value, dict } = place
    const isUnknown = value instanceof PDFStream && kindOfStream(place, value) === 'unknown'
    const owner = contentAt(place) ?? (isUnknown ? value : undefined)
    if (!owner || drawn.has(owner)) continue
    drawn.add(owner)
    const resources =
      owner instanceof PDFPageLeaf
        ? owner.Resources()
        : [dictOf(owner), fontOf.get(dict), dict]
            .map((each) => dictAt(each, 'Resources'))
            .find(Boolean)
    aside.push({ owner, resources, pages: new Set(), place })
  }
  return aside
}

export async function readUnseen(document: PDFDocument): Promise<Unseen[]> {
  const partsIn = readerOfParts(document)
  const hasText = ({ owner }: Content) => operationsIn(contentOf(document, owner)).some(drawsText)
  const saysSomething = (content: Content, within: readonly Owner[] = []): boolean =>
    !within.includes(content.owner) &&
    (hasText(content) ||
      partsIn(content).drawn.some((part) => saysSomething(part, [...within, content.owner])))
  const hasFonts = (content: Content, within: readonly Owner[] = []): boolean =>
    within.includes(content.owner) ||
    (hasOwnFonts(content) &&
      partsIn(content).drawn.every((part) => hasFonts(part, [...within, content.owner])))
  const hasOwnFonts = (content: Content): boolean => {
    if (!hasText(content)) return true
    const named = usedIn(document, contentOf(document, content.owner), content.resources).get(
      'Font',
    )!
    const fonts = dictAt(content.resources, 'Font')
    return named.size > 0 && [...named].every((each) => dictOf(fonts?.lookup(each)))
  }
  const contents = contentsToRead(document).filter((content) => saysSomething(content))
  const texts = await readAsPages(
    document,
    contents.map(({ owner, resources }) => () => ({
      contents: owner instanceof PDFStream ? owner : owner.get(name('Contents')),
      resources,
    })),
  )
  return contents.map((content, index) => {
    const { pages, look, place } = content
    return { text: texts[index]!, hasFonts: hasFonts(content), pages, look, place }
  })
}

const FEWEST_LETTERS = 2
export function hidesText({ text, hasFonts, look, place }: Unseen): boolean {
  const unread = hasFonts ? text.letters.filter(({ isReadable }) => !isReadable) : text.letters
  return (!!place || (!!look && !look.isShown)) && unread.length >= FEWEST_LETTERS
}

export const isUnreadOnPages = ({ text, pages, look }: Unseen, { shown }: Words): boolean =>
  pages.size > 0 && !look && !!unreadPlaceIn(text, shown)

export function wordsIn({ text, pages, look }: Unseen, { shown, hidden }: Words): string[] {
  const finder = pages.size && !look ? shown : hidden
  return text.readings.flatMap(({ text }) =>
    finder.find(text).map(({ start, end }) => text.slice(start, end)),
  )
}
