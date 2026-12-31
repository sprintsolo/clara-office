import { foldRadicals } from '../../../../apps/pdf/src/shared/radicals'
import type { PdfRect } from '../contract'
import type { EffectOf } from './effect'
import type { LetterOnPage } from './look'
import { around, rounded } from './rects'

/** In points. A letter that GenOffice draws again can stand this far from where it was. */
const SAME_PLACE = 0.6
/** What a number loses on its way through the file. */
const ROUNDING = 0.01

const plain = (text: string) => foldRadicals(text).normalize('NFKC').replace(/\s+/g, '')
const spelled = (letters: readonly LetterOnPage[]) =>
  letters.map(({ text }) => plain(text)).join('')

const isAt = (a: PdfRect, b: PdfRect) =>
  Math.abs(a[0] - b[0]) < SAME_PLACE && Math.abs(a[1] - b[1]) < SAME_PLACE
export const isWithin = ([left, bottom, right, top]: PdfRect, area: PdfRect) => {
  const [x, y] = [(left + right) / 2, (bottom + top) / 2]
  return (
    x >= area[0] - ROUNDING &&
    y >= area[1] - ROUNDING &&
    x <= area[2] + ROUNDING &&
    y <= area[3] + ROUNDING
  )
}

class Letters {
  readonly #byText: Map<string, LetterOnPage[]>
  constructor(all: readonly LetterOnPage[]) {
    this.#byText = Map.groupBy(all, ({ text }) => text)
  }
  /** Whether the same letter is at the same place, which is then taken out. */
  take({ text, rect }: LetterOnPage): boolean {
    const same = this.#byText.get(text)
    const index = same?.findIndex((other) => isAt(other.rect, rect)) ?? -1
    if (index >= 0) same!.splice(index, 1)
    return index >= 0
  }
  rest = (): ReadonlySet<LetterOnPage> => new Set([...this.#byText.values()].flat())
}

type TextEffect = EffectOf<'text'>
export type LettersOfEdits = {
  /** Letters that are gone or moved, and that no edit named. */
  lost: readonly LetterOnPage[]
  replaced: readonly LetterOnPage[]
  added: readonly LetterOnPage[]
}

/** The letters in one row that spell the text, or nothing. */
function rowThatSpells(letters: readonly LetterOnPage[], text: string): LetterOnPage[] {
  const each = letters.flatMap((letter) =>
    Array.from({ length: plain(letter.text).length }, () => letter),
  )
  const at = text ? spelled(letters).indexOf(text) : -1
  return at < 0 ? [] : [...new Set(each.slice(at, at + text.length))]
}

/** As many of the letters as the text has of each, for a text that does not stand in one row. */
function lettersOf(letters: readonly LetterOnPage[], text: string): LetterOnPage[] {
  const left = Map.groupBy(text, (letter) => letter)
  return letters.filter((letter) =>
    [...plain(letter.text)].every((each) => left.get(each)?.pop() !== undefined),
  )
}

const spelling = (letters: readonly LetterOnPage[], text: string) => {
  const row = rowThatSpells(letters, text)
  return row.length ? row : lettersOf(letters, text)
}

export function lettersOfEdits(
  before: readonly LetterOnPage[],
  after: readonly LetterOnPage[],
  effects: readonly TextEffect[],
): LettersOfEdits {
  const replaced = new Set<LetterOnPage>()
  for (const { replaces } of effects) {
    if (!replaces) continue
    const there = before.filter(
      (letter) => !replaced.has(letter) && isWithin(letter.rect, replaces.rect),
    )
    for (const letter of spelling(there, plain(replaces.text))) replaced.add(letter)
  }
  const found = new Letters(after)
  const lost = before.filter((letter) => !replaced.has(letter) && !found.take(letter))
  const rest = found.rest()
  return {
    lost,
    replaced: [...replaced],
    added: after.filter((letter) => rest.has(letter)),
  }
}

const areaOf = (letters: readonly LetterOnPage[]) =>
  rounded(around(letters.map(({ rect }) => rect)))
const inOrder = (text: string) => [...text].sort().join('')
const TAKEN = '\0'

/** Where each new text stands, or nothing when the page does not show them all and nothing else. */
export function placesOfTexts(
  added: readonly LetterOnPage[],
  effects: readonly TextEffect[],
): Map<TextEffect, PdfRect | null> | undefined {
  const places = new Map<TextEffect, PdfRect | null>()
  const longestFirst = effects.toSorted((a, b) => b.text.length - a.text.length)
  let left = added
  const take = (effect: TextEffect, letters: readonly LetterOnPage[]) => {
    places.set(effect, letters.length ? areaOf(letters) : null)
    left = left.filter((letter) => !letters.includes(letter))
  }
  const others = longestFirst.filter((effect) => {
    const row = rowThatSpells(left, plain(effect.text))
    if (row.length || !plain(effect.text)) take(effect, row)
    else return true
  })
  for (const effect of others) {
    const letters = lettersOf(left, plain(effect.text))
    if (spelled(letters).length < plain(effect.text).length) return
    take(effect, letters)
  }
  return left.length ? undefined : places
}
