import type { PdfContent } from '../contract'
import type { Line } from './lines'
import { around, rounded } from './rects'

type Match = NonNullable<PdfContent['matches']>[number]

/** Scripts that end a line inside a word. */
const EAST_ASIAN = /[\p{Script=Hangul}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u
const [NEXT_ROW, ELSEWHERE] = ['\n', '\t']
const SPECIAL = /[\\^$.*+?()[\]{}|/]/g

function patternOf(text: string): RegExp {
  const words = text.trim().split(/\s+/)
  const pattern = words.map((word) => {
    const letters = [...word]
    return letters
      .map((letter, index) => {
        const next = letters[index + 1]
        const mayBreak = next && EAST_ASIAN.test(letter) && EAST_ASIAN.test(next)
        return letter.replace(SPECIAL, '\\$&') + (mayBreak ? `${NEXT_ROW}?` : '')
      })
      .join('')
  })
  return new RegExp(pattern.join('\\s+'), 'giu')
}

/** Finds the texts on one page. */
export function finderOf(texts: readonly string[]) {
  const patterns = texts.map((text) => ({ text, pattern: patternOf(text) }))
  return (lines: readonly Line[]): Match[] => {
    let page = ''
    const starts = lines.map((line, index) => {
      if (index) page += line.continues ? NEXT_ROW : ELSEWHERE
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
