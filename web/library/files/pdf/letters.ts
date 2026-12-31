import { foldRadicals } from '../../../../apps/pdf/src/shared/radicals'
import type { PdfRect } from '../contract'
import type { EffectOf } from './effect'
import type { LetterOnPage } from './look'
import { around, rounded } from './rects'

const POINTS_THAT_A_LETTER_DRAWN_AGAIN_CAN_BE_OFF = 0.6
const ROUNDING = 0.01
const NARROWEST_SPACE = 0.1
const OVERLAP_OF_TILTED_LETTERS = 0.2

const plain = (text: string) => foldRadicals(text).normalize('NFKC').replace(/\s+/g, '')
const letterOfEachCharacter = (letters: readonly LetterOnPage[]) =>
  letters.flatMap((letter) => Array.from({ length: plain(letter.text).length }, () => letter))
const spelled = (letters: readonly LetterOnPage[]) =>
  letters.map(({ text }) => plain(text)).join('')

export const isAt = (a: PdfRect, b: PdfRect) =>
  [0, 1].every(
    (axis) => Math.abs(a[axis]! - b[axis]!) < POINTS_THAT_A_LETTER_DRAWN_AGAIN_CAN_BE_OFF,
  )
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
  takeSame({ text, rect }: LetterOnPage): boolean {
    const same = this.#byText.get(text)
    const index = same?.findIndex((other) => isAt(other.rect, rect)) ?? -1
    if (index >= 0) same!.splice(index, 1)
    return index >= 0
  }
  rest = (): ReadonlySet<LetterOnPage> => new Set([...this.#byText.values()].flat())
}

type TextEffect = EffectOf<'text'>
type LettersOfEdits = {
  lost: readonly LetterOnPage[]
  replaced: ReadonlyMap<TextEffect, readonly LetterOnPage[]>
  added: readonly LetterOnPage[]
}

function rowThatSpells(
  letters: readonly LetterOnPage[],
  text: string,
  [x, y]: TextEffect['near'],
): LetterOnPage[] {
  const each = letterOfEachCharacter(letters)
  const all = spelled(letters)
  let [nearest, least]: [LetterOnPage[], number] = [[], Infinity]
  for (let at = all.indexOf(text); text && at >= 0; at = all.indexOf(text, at + 1)) {
    const [left, bottom] = each[at]!.rect
    const distance = Math.hypot(left - x, bottom - y)
    if (distance >= least) continue
    least = distance
    nearest = [...new Set(each.slice(at, at + text.length))]
  }
  return nearest
}

function lettersInAnyOrder(letters: readonly LetterOnPage[], text: string): LetterOnPage[] {
  const left = Map.groupBy(text, (letter) => letter)
  return letters.filter((letter) =>
    [...plain(letter.text)].every((each) => left.get(each)?.pop() !== undefined),
  )
}

export function lettersOfEdits(
  before: readonly LetterOnPage[],
  after: readonly LetterOnPage[],
  effects: readonly TextEffect[],
): LettersOfEdits {
  const replaced = new Map<TextEffect, readonly LetterOnPage[]>()
  let left = before
  for (const effect of effects) {
    const { replaces } = effect
    if (!replaces) continue
    const there = left.filter(({ rect }) => isWithin(rect, replaces.rect))
    const text = plain(replaces.text)
    const [x, y] = replaces.rect
    const row = rowThatSpells(there, text, [x, y])
    const letters = row.length ? row : lettersInAnyOrder(there, text)
    replaced.set(effect, letters)
    left = left.filter((letter) => !letters.includes(letter))
  }
  const found = new Letters(after)
  const lost = left.filter((letter) => !found.takeSame(letter))
  const rest = found.rest()
  return {
    lost,
    replaced,
    added: after.filter((letter) => rest.has(letter)),
  }
}

const sizeOf = ({ rect }: LetterOnPage) => Math.max(rect[2] - rect[0], rect[3] - rect[1])
const gapBetween = ({ rect: a }: LetterOnPage, { rect: b }: LetterOnPage) =>
  Math.max(b[0] - a[2], a[0] - b[2], b[1] - a[3], a[1] - b[3])

export function hasItsSpaces(letters: readonly LetterOnPage[], text: string): boolean {
  if (spelled(letters) !== plain(text)) return true
  const each = letterOfEachCharacter(letters)
  const starts = new Set<LetterOnPage>()
  let at = 0
  for (const word of text.trim().split(/\s+/)) {
    starts.add(each[at]!)
    at += plain(word).length
  }
  const pairs = letters.slice(1).map((letter, index) => ({
    gap: gapBetween(letters[index]!, letter),
    isSpace: starts.has(letter),
    size: Math.max(sizeOf(letters[index]!), sizeOf(letter)),
  }))
  const inWords = pairs
    .flatMap(({ gap, isSpace, size }) => (isSpace ? [] : gap / size))
    .sort((a, b) => a - b)
  const usual = inWords[inWords.length >> 1] ?? 0
  if (usual < -OVERLAP_OF_TILTED_LETTERS) return true
  return pairs.every(({ gap, isSpace, size }) => !isSpace || gap / size - usual > NARROWEST_SPACE)
}

export const areaOf = (letters: readonly LetterOnPage[]) =>
  rounded(around(letters.map(({ rect }) => rect)))

export function lettersOfEach(
  added: readonly LetterOnPage[],
  effects: readonly TextEffect[],
): Map<TextEffect, readonly LetterOnPage[]> | undefined {
  const found = new Map<TextEffect, readonly LetterOnPage[]>()
  const longestFirst = effects.toSorted((a, b) => b.text.length - a.text.length)
  let left = added
  const take = (effect: TextEffect, letters: readonly LetterOnPage[]) => {
    found.set(effect, letters)
    left = left.filter((letter) => !letters.includes(letter))
  }
  const others = longestFirst.filter((effect) => {
    const row = rowThatSpells(left, plain(effect.text), effect.near)
    if (row.length || !plain(effect.text)) take(effect, row)
    else return true
  })
  for (const effect of others) {
    const letters = lettersInAnyOrder(left, plain(effect.text))
    if (spelled(letters).length < plain(effect.text).length) return
    take(effect, letters)
  }
  return left.length ? undefined : found
}
