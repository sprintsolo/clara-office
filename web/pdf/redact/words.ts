import { Finder, phraseOf, wordOf, type Pattern } from './finder'
import { fold, isHangul, isIdeographic, isNumber } from './folded'
import { isKoreanName, namesIn } from './names'
import type { Gone, Range } from './text-ranges'

export type Words = {
  shown: Finder
  hidden: Finder
  runs: readonly string[]
}

const MOST_WORDS_EACH_ON_ITS_OWN = 4
const [FEWEST_LETTERS, FEWEST_CAPITALS, FEWEST_DIGITS] = [3, 5, 4]
const FEWEST_WITHOUT_ALPHABET = 2
const PARTICLES = /(?:에게|에서|[은는이가을를의에와과도로님께씨])$/
const [FEWEST_BEFORE_A_PARTICLE, FEWEST_WITH_A_PARTICLE] = [3, 4]

const PARTS =
  /\p{Nd}+(?:[\p{P}\p{S}]\p{Nd}+)*|\p{Script=Hangul}+|[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー]+|(?:(?!\p{Script=Hangul}|\p{Script=Han}|\p{Script=Hiragana}|\p{Script=Katakana})[\p{L}\p{M}])+/gu
const ADDRESS = /@|_|:\/\/|\p{L}\.\p{L}|\p{L}\p{Nd}|\p{Nd}\p{L}/u
const FEWEST_IN_ADDRESS = 5
const LOWER_CASE_WORD = /^\p{P}*(\p{Ll}[\p{L}\p{M}'’]*)\p{P}*$/u

const lettersOf = (text: string) => fold(text).letters
const withWholeWords = (text: string) => text.replace(/[-\u2010\u00ad]+\r?\n(?=\p{Ll})/gu, '')
const wordsOf = (text: string) => text.split(/\s+/).filter((word) => lettersOf(word))
const partsOf = (text: string) => text.normalize('NFC').match(PARTS) ?? []
const isWithoutAlphabet = (letters: string) => isHangul(letters) || isIdeographic(letters)
const digitsIn = (letters: string) => letters.match(/\p{Nd}/gu)?.length ?? 0

const withoutParticle = (letters: string): string[] => {
  if (!isHangul(letters) || letters.length < FEWEST_WITH_A_PARTICLE) return [letters]
  const stem = letters.replace(PARTICLES, '')
  return stem.length >= FEWEST_BEFORE_A_PARTICLE ? [letters, stem] : [letters]
}
const patternsOf = (word: string) => withoutParticle(lettersOf(word)).map(wordOf)

function grown(text: string, { start, end }: Range): Range {
  const { from, to, isEdge } = fold(text)
  let first = from.findIndex((at) => at >= start)
  let last = to.findLastIndex((at) => at <= end)
  if (first < 0 || last < first) return { start, end }
  while (!isEdge[first]) first--
  while (!isEdge[last + 1]) last++
  return { start: Math.min(from[first]!, start), end: Math.max(to[last]!, end) }
}

function withNeighbours(text: string, { start, end }: Range): Pattern[] {
  const before = wordsOf(text.slice(0, start)).at(-1)
  const after = wordsOf(text.slice(end))[0]
  const word = text.slice(start, end)
  return [before && `${before} ${word}`, after && `${word} ${after}`].flatMap((words) =>
    words ? { letters: lettersOf(words), edges: { start: true, end: true } } : [],
  )
}

export const patternOfRun = (text: string): Pattern =>
  partsOf(text).length === 1 ? wordOf(lettersOf(text)) : phraseOf(lettersOf(text))

type Vocabulary = { isInLowerCase(letters: string): boolean; isShown(letters: string): boolean }

function vocabularyOf(shown: readonly string[], gone: readonly string[]): Vocabulary {
  const inLowerCase = new Set<string>()
  for (const text of [...shown, ...gone])
    for (const word of new Set(text.split(/\s+/))) {
      const found = LOWER_CASE_WORD.exec(word)?.[1]
      if (found) inLowerCase.add(lettersOf(found))
    }
  const words = new Set(shown.flatMap((text) => partsOf(text).map(lettersOf)))
  const all = shown.map(lettersOf).join(' ')
  return {
    isInLowerCase: (letters) => inLowerCase.has(letters),
    isShown: (letters) => (isWithoutAlphabet(letters) ? all.includes(letters) : words.has(letters)),
  }
}

function tells(word: string, isInLongRun: boolean, { isInLowerCase }: Vocabulary): boolean {
  const letters = lettersOf(word)
  if (digitsIn(letters) >= FEWEST_DIGITS) return true
  if (ADDRESS.test(word) && letters.length >= FEWEST_IN_ADDRESS) return true
  if (isWithoutAlphabet(letters))
    return isInLongRun
      ? withoutParticle(letters).some(isKoreanName)
      : letters.length >= FEWEST_WITHOUT_ALPHABET
  if (isNumber(letters) || isInLowerCase(letters)) return false
  const hasCase = word.toUpperCase() !== word.toLowerCase()
  if (!hasCase) return !isInLongRun && letters.length >= FEWEST_LETTERS
  if (!/^\p{Lu}/u.test(word)) return false
  return letters.length >= (word === word.toUpperCase() ? FEWEST_CAPITALS : FEWEST_LETTERS)
}

const isNoLongerShown = (word: string, { isShown }: Vocabulary) => {
  const letters = lettersOf(word)
  const fewest = isWithoutAlphabet(letters) ? FEWEST_WITHOUT_ALPHABET : FEWEST_LETTERS
  return letters.length >= fewest && !isShown(letters)
}

const saysLittle = (letters: string) =>
  letters.length < 2 || (isNumber(letters) && letters.length < FEWEST_LETTERS)

const isShort = (text: string) => wordsOf(text).length <= MOST_WORDS_EACH_ON_ITS_OWN

const FEWEST_IN_LINE = 3

type Lines = { alone: readonly Range[]; ofParagraph: readonly Range[] }

function linesOf(text: string, range: Range): Lines {
  const words = text.slice(range.start, range.end)
  const lines = Array.from(words.matchAll(/[^\r\n]+/g), ({ 0: line, index }) => ({
    line,
    start: range.start + index,
    end: range.start + index + line.length,
  }))
  const isList = withWholeWords(words) === words && lines.every(({ line }) => isShort(line))
  if (isList) return { alone: lines, ofParagraph: [] }
  const whole = lines.slice(0, -1).filter(({ line }) => wordsOf(line).length >= FEWEST_IN_LINE)
  return { alone: [range], ofParagraph: whole }
}

function patternsOfNames(text: string, { isInLowerCase }: Vocabulary): Pattern[] {
  const asWritten = (pattern: Pattern): Pattern => ({ ...pattern, needsCapital: true })
  return namesIn(text).flatMap((words) => {
    const each = words.map(lettersOf)
    const pairs = each.flatMap((letters, index) => {
      const next = each[index + 1]
      const isOfShort = next && Math.min(letters.length, next.length) < FEWEST_LETTERS
      return isOfShort && ![letters, next].some(isInLowerCase) ? [phraseOf(letters + next)] : []
    })
    const long = each.filter((letters) => letters.length >= FEWEST_LETTERS)
    return [...pairs, ...long.map(wordOf)].map(asWritten)
  })
}

export function wordsToFind(gone: readonly Gone[], shown: readonly string[]): Words {
  const textOf = (text: string, { start, end }: Range) => withWholeWords(text.slice(start, end))
  const lines = gone.flatMap(({ text, parts }) =>
    parts.map((part) => ({ text, ...linesOf(text, part) })),
  )
  const withWhole = (text: string, run: Range, isPart: boolean) => {
    const whole = grown(text, run)
    return { text, whole, removed: textOf(text, run), words: textOf(text, whole), isPart }
  }
  const runs = [
    ...gone.flatMap(({ text, runs }) => runs.map((run) => withWhole(text, run, false))),
    ...lines.flatMap(({ text, alone }) => alone.map((run) => withWhole(text, run, true))),
  ]
  const ofParagraphs = lines.flatMap(({ text, ofParagraph }) =>
    ofParagraph.map((line) => textOf(text, line)),
  )
  const vocabulary = vocabularyOf(
    shown.map(withWholeWords),
    runs.map(({ words }) => words),
  )
  const patterns = runs.flatMap(({ text, whole, removed, words, isPart }) => {
    if (saysLittle(lettersOf(removed)) && lettersOf(words) === lettersOf(removed))
      return isPart ? [] : withNeighbours(text, whole)
    const telling = [...wordsOf(words), ...partsOf(words)].filter((word) =>
      tells(word, !isShort(words), vocabulary),
    )
    const cut = wordsOf(words).length === 1 && words !== removed ? [words] : []
    return [
      patternOfRun(removed),
      ...[...telling, ...cut].flatMap(patternsOf),
      ...patternsOfNames(words, vocabulary),
    ]
  })
  const unseen = runs.flatMap(({ words }) =>
    partsOf(words)
      .filter((word) => isNoLongerShown(word, vocabulary))
      .flatMap(patternsOf),
  )
  const all = [...patterns, ...ofParagraphs.map(patternOfRun)]
  return {
    shown: new Finder(all),
    hidden: new Finder([...all, ...unseen]),
    runs: [...runs.map(({ removed }) => removed), ...ofParagraphs],
  }
}
