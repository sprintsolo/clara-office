import { PDFName, type PDFDict, type PDFDocument, type PDFStream } from 'pdf-lib'
import { dictAt, withParents } from '../compose/objects'
import type { Area } from './area'
import { annotationsOf, isKind, pagesThatUse } from './file-places'
import type { Finder } from './finder'
import { isSeen } from './looks'
import type { Place } from './said'
import { lettersOf, type ShownWords } from './shown-words'
import { wordsIn, type Unseen } from './unseen'
import type { Words } from './words'

type Content = PDFDict | PDFStream
export type ShownPlace = { page: number; rect?: Area['rect'] }
export type Kept = {
  /** What may not be said at a place: all but the words that are shown there. */
  finderAt(place: Place): Finder
  /** Whether the pages that draw a content show what it says in place of its letters. */
  isShownBy(content: Content, text: string): boolean
}

const OF_TEXT_BOX = new Set(['Contents', 'RC'])
const OF_FIELD = new Set(['V', 'RV', 'Opt'])
const OF_BUTTON = new Set(['CA'])

function pagesThatDraw(document: PDFDocument, content: Content): number[] {
  const own = document.getPages().findIndex(({ node }) => node === content)
  if (own >= 0) return [own]
  return pagesThatUse(document, new Set([content])).map(({ page }) => page)
}

export function keptIn(
  document: PDFDocument,
  words: Words,
  shown: ShownWords,
  unseen: readonly Unseen[],
): Kept {
  const inLook = new Map<PDFDict, string[]>()
  for (const each of unseen) {
    const { of, at, isShown } = each.look ?? {}
    const said = wordsIn(each, words)
    if (of && at && isShown && shown.areOnPage(said, at.page)) inLook.set(of, said.map(lettersOf))
  }

  const kept = new Map<PDFDict, { keys: ReadonlySet<string>; words: ReadonlySet<string> }>()
  const keep = (dict: PDFDict, keys: ReadonlySet<string>, more: readonly string[]) =>
    kept.set(dict, { keys, words: new Set([...(kept.get(dict)?.words ?? []), ...more]) })
  for (const annotation of annotationsOf(document)) {
    const { dict, page, rect } = annotation
    const here = [...shown.lettersAt({ page, rect }), ...(inLook.get(dict) ?? [])]
    if (!isSeen(annotation) || !here.length) continue
    if (isKind(dict, 'FreeText')) keep(dict, OF_TEXT_BOX, here)
    if (!isKind(dict, 'Widget')) continue
    for (const field of withParents(dict)) keep(field, OF_FIELD, here)
    const button = dictAt(dict, 'MK')
    if (button) keep(button, OF_BUTTON, here)
  }
  const pagesOf = new Map<Content, number[]>()
  return {
    finderAt({ dict, under, value }) {
      const its = kept.get(dict)
      if (!its?.keys.has(under) || value instanceof PDFName) return words.hidden
      return words.hidden.except(its.words)
    },
    isShownBy(content, text) {
      const pages = pagesOf.get(content) ?? pagesThatDraw(document, content)
      pagesOf.set(content, pages)
      const said = words.hidden.find(text).map(({ start, end }) => text.slice(start, end))
      return pages.length > 0 && pages.every((page) => shown.areOnPage(said, page))
    },
  }
}
