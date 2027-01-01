import type { PdfContent } from '../contract'
import type { Line } from './lines'
import { around, rounded } from './rects'

type Match = NonNullable<PdfContent['matches']>[number]

/** Scripts that end a line inside a word. */
const EAST_ASIAN = /[\p{Script=Hangul}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u
const [NEXT_ROW, ELSEWHERE] = ['\n', '\t']
/** The one of the keyboard, the typographic one, and the one that only shows at the end of a line. */
const HYPHEN = '[-\\u2010\\u00ad]'
const SPECIAL = /[\\^$.*+?()[\]{}|/]/g
export const literally = (text: string) => text.replace(SPECIAL, '\\$&')

function patternOf(text: string): RegExp {
  const words = text.trim().split(/\s+/)
  const pattern = words.map((word) => {
    const letters = [...word]
    return letters
      .map((letter, index) => {
        const next = letters[index + 1]
        const isHyphen = new RegExp(HYPHEN).test(letter)
        const written = isHyphen ? HYPHEN : literally(letter)
        if (!next) return written
        if (isHyphen) return `${written}${NEXT_ROW}?`
        const breaksHere = [letter, next].some((each) => EAST_ASIAN.test(each))
        return `${written}(?:${HYPHEN}${breaksHere ? '?' : ''}${NEXT_ROW})?`
      })
      .join('')
  })
  return new RegExp(pattern.join(`[ ${NEXT_ROW}]+`), 'giu')
}

export function finderOf(texts: readonly string[]) {
  const patterns = texts.map((text) => ({ text, pattern: patternOf(text) }))
  return (lines: readonly Line[]): Match[] => {
    let page = ''
    const starts = lines.map((line, index) => {
      if (index) page += line.continuesTheOneBefore ? NEXT_ROW : ELSEWHERE
      const start = page.length
      page += line.text
      return start
    })
    return patterns.flatMap(({ text, pattern }) =>
      [...page.matchAll(pattern)].map(({ index: from, 0: found }) => ({
        text,
        places: lines.flatMap(({ place, letters, text: line }, index) => {
          const [first, last] = [from - starts[index]!, from + found.length - starts[index]!]
          if (first >= line.length || last <= 0) return []
          const inMatch = letters.filter(({ at }) => at >= first && at < last)
          return { page: place.page, rect: rounded(around(inMatch.map(({ rect }) => rect))) }
        }),
      })),
    )
  }
}
