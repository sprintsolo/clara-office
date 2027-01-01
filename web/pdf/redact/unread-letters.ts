import type { Finder } from './finder'
import { fold, isWithoutAlphabet } from './folded'
import type { ShownPlace } from './kept'
import type { Letter, PageText, Reading } from './reading'
import { around, type Rect } from './rects'
import type { Words } from './words'

function wordsOf({ text, parts }: Reading): Letter[][] {
  const words: Letter[][] = []
  let done = 0
  for (const { start, end, letters } of parts) {
    if (!words.length || /\s/.test(text.slice(done, start))) words.push([])
    words.at(-1)!.push(...letters)
    done = end
  }
  return words
}

const UNREAD = Symbol('a letter that the file does not name')
type Said = string | typeof UNREAD
const MOST_IN_ONE = 3

function canBe(letters: readonly Said[], word: string): boolean {
  const isInside = isWithoutAlphabet(word)
  const most = isInside ? 1 : MOST_IN_ONE
  const tried = new Set<string>()
  const goesOn = (at: number, done: number): boolean => {
    if (done === word.length) return isInside || at === letters.length
    const letter = letters[at]
    if (letter === undefined || done > word.length || tried.has(`${at} ${done}`)) return false
    tried.add(`${at} ${done}`)
    if (letter !== UNREAD)
      return word.startsWith(letter, done) && goesOn(at + 1, done + letter.length)
    return Array.from({ length: most }, (_, index) => done + index + 1).some((next) =>
      goesOn(at + 1, next),
    )
  }
  return letters.some((_, at) => (isInside || at === 0) && goesOn(at, 0))
}

function hasRowOf(letters: readonly Said[], count: number): boolean {
  let row = 0
  return letters.some((letter) => (row = letter === UNREAD ? row + 1 : 0) >= count)
}

function canSay(word: readonly Letter[], { wanted }: Finder): boolean {
  const letters = word
    .map(({ said, isReadable }): Said => (isReadable ? fold(said).letters : UNREAD))
    .filter(Boolean)
  if (hasRowOf(letters, Math.min(...wanted.map(({ length }) => length)))) return true
  return letters.some((letter) => letter !== UNREAD) && wanted.some((each) => canBe(letters, each))
}

export function unreadPlaceIn({ readings }: PageText, finder: Finder): Rect | undefined {
  const words = readings
    .flatMap(wordsOf)
    .filter((word) => word.some(({ isReadable }) => !isReadable) && canSay(word, finder))
  return words.length ? around(words.flat().map(({ rect }) => rect)) : undefined
}

export const unreadOn = (pages: readonly PageText[], { shown }: Words): ShownPlace[] =>
  pages.flatMap((text, page) => {
    const rect = unreadPlaceIn(text, shown)
    return rect ? { page, rect } : []
  })
