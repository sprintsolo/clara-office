import * as original from '../../../apps/pdf/src/renderer/search'
import {
  isIn,
  placesIfAllFound,
  placesOfUnsavedWords,
  placesToRedact,
  readLettersOf,
} from '../../apps/pdf-places'
import type { LettersOfPage } from '../../pdf/letters-of-page'

export * from '../../../apps/pdf/src/renderer/search'

type Letters = LettersOfPage | { failure: unknown }
type EntryWithLetters = original.PageEntry & { letters?: Letters }

export type SearchIndexCache = original.SearchIndexCache & {
  readonly withoutLetters: original.SearchIndexCache
}

export const createSearchIndexCache = (
  ...[openScratch]: Parameters<typeof original.createSearchIndexCache>
): SearchIndexCache => {
  const cache = original.createSearchIndexCache(openScratch)
  let known: { doc: unknown; index: Promise<original.SearchIndex> } | undefined
  return {
    ...cache,
    withoutLetters: cache,
    get(doc) {
      if (known?.doc === doc) return known.index
      const forget = () => {
        if (known?.index === index) known = undefined
      }
      const letters = readLettersOf(doc).catch((failure: unknown) => {
        forget()
        return { failure }
      })
      const index = Promise.all([cache.get(doc), letters]).then(([entries, pages]) =>
        entries.map((entry, page): EntryWithLetters => ({
          ...entry,
          letters: 'failure' in pages ? pages : pages[page]!,
        })),
      )
      known = { doc, index }
      index.catch(forget)
      return index
    },
    clear() {
      known = undefined
      cache.clear()
    },
  }
}

/** GenOffice places letters by their share of the line. On an item as wide as its text that share is the range itself. */
const withRangesAsPlaces = (index: original.SearchIndex): original.SearchIndex =>
  index.map(({ text, lower }) => ({
    text,
    lower,
    items: [{ start: 0, end: text.length, x: 0, y: 0, w: text.length, h: 1 }],
  }))
const rangeOf = ({ rects: [range] }: original.SearchMatch) =>
  [Math.round(range![0]), Math.round(range![2])] as const

export const searchInIndex: typeof original.searchInIndex = (index, query, options) =>
  original.searchInIndex(withRangesAsPlaces(index), query, options).flatMap((match) => {
    const entry = index[match.pageIndex]! as EntryWithLetters
    const range = rangeOf(match)
    const isKnown = entry.letters && 'said' in entry.letters
    const places = isKnown && placesIfAllFound(entry, entry.letters as LettersOfPage, range)
    const rects = places || original.rangeRects(entry.items, ...range)
    return rects.length ? [{ ...match, rects: rects.map(([...rect]) => rect) }] : []
  })

export const findPatternsInIndex: typeof original.findPatternsInIndex = (index, patterns, skip) =>
  original.findPatternsInIndex(withRangesAsPlaces(index), patterns, skip).map((match) => {
    const entry = index[match.pageIndex]! as EntryWithLetters
    const range = rangeOf(match)
    const { letters } = entry
    if (letters && 'failure' in letters) throw letters.failure
    const places = letters
      ? placesToRedact(entry, letters, range)
      : placesOfUnsavedWords(entry, range)
    const isTilted = entry.items.some((item) => item.rot && isIn(item, range))
    const isLeftToPerson = isTilted || !places?.length
    const rects = (places ?? []).map(([...rect]) => rect)
    return { ...match, rects, ...(isLeftToPerson && { rotated: true }) }
  })

/** GenOffice widens each place to make up for the estimate. */
export const patternMarks: typeof original.patternMarks = (matches, room) => {
  const places = matches.filter(({ rotated }) => !rotated).flatMap(({ rects }) => rects)
  const { marks, ...counts } = original.patternMarks(matches, room)
  return { ...counts, marks: marks.map((mark, at) => ({ ...mark, rect: places[at]! })) }
}
