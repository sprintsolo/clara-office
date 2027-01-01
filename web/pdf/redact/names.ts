import { fold } from './folded'
import { isSmallWord } from './small-words'

const CAPITAL_WORDS =
  /(?<![\p{L}\p{M}\p{Nd}])\p{Lu}[\p{L}\p{M}'’.-]*(?:\s+\p{Lu}[\p{L}\p{M}'’.-]*)+/gu
const NOT_IN_NAMES = new Set(
  'a all an and any as at by each every for from if in it my no not of on or our per that the these this those to we with you your'.split(
    ' ',
  ),
)
const MOST_IN_NAME = 3

const isInName = (word: string) => !NOT_IN_NAMES.has(fold(word).letters)
const capitalWordsIn = (text: string): string[][] =>
  (text.match(CAPITAL_WORDS) ?? []).map((words) => words.split(/\s+/))

export const namesIn = (text: string): string[][] =>
  capitalWordsIn(text).filter((words) => words.length <= MOST_IN_NAME && words.every(isInName))

export const pairsInCapitals = (text: string): string[][] =>
  capitalWordsIn(text)
    .filter((words) => words.length > MOST_IN_NAME && words.every((w) => w === w.toUpperCase()))
    .flatMap((words) => words.slice(1).map((word, index) => [words[index]!, word]))
    .filter((pair) => pair.every((word) => isInName(word) && !isSmallWord(fold(word).letters)))

const [FEWEST_IN_SURNAME, FEWEST_IN_LOGIN] = [3, 4]

export function loginsOf(name: readonly string[]): string[] {
  const logins = name.flatMap((word, index) => {
    const others = name.filter((_, at) => at !== index)
    const initials = others.map((other) => other[0]!)
    const short = word.length < FEWEST_IN_SURNAME ? [] : [...initials, initials.join('')]
    return [...short, ...others].filter(Boolean).flatMap((other) => [other + word, word + other])
  })
  return [...new Set(logins)].filter((login) => login.length >= FEWEST_IN_LOGIN)
}
