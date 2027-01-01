import { Finder } from './finder'
import { fold } from './folded'
import { rectsOf, type PageText } from './reading'
import type { ShownPlace } from './kept'
import { patternOfRun } from './words'

export type StillShown = { text: string; places: ShownPlace[] }

const SAME_PLACE = 1
const isSame = (one: ShownPlace, other: ShownPlace): boolean =>
  !one.rect === !other.rect &&
  !one.rect?.some((side, index) => Math.abs(side - other.rect![index]!) > SAME_PLACE)

export const lettersOf = (text: string) => fold(text).letters

export class ShownWords {
  readonly #byLetters = new Map<string, StillShown>()
  readonly #onPage = new Map<number, { letters: string; place: ShownPlace }[]>()
  readonly #seen = new Set<string>()

  add(text: string, place: ShownPlace): void {
    const letters = lettersOf(text)
    const key = JSON.stringify([letters, place])
    if (this.#seen.has(key)) return
    this.#seen.add(key)
    const shown = this.#byLetters.get(letters) ?? { text: text.replace(/\s+/g, ' '), places: [] }
    this.#byLetters.set(letters, shown)
    shown.places.push(place)
    const onPage = this.#onPage.get(place.page) ?? []
    this.#onPage.set(place.page, onPage)
    onPage.push({ letters, place })
  }

  addAllIn({ readings }: PageText, page: number, finder: Finder): void {
    for (const reading of readings)
      for (const range of finder.find(reading.text))
        for (const rect of rectsOf(reading, range))
          this.add(reading.text.slice(range.start, range.end), { page, rect })
  }

  get all(): StillShown[] {
    return [...this.#byLetters.values()]
  }

  get places(): ShownPlace[] {
    return this.all.flatMap(({ places }) => places)
  }

  lettersAt(place: ShownPlace): string[] {
    const onPage = this.#onPage.get(place.page) ?? []
    return onPage.filter((each) => isSame(each.place, place)).map(({ letters }) => letters)
  }

  isAt(text: string, place: ShownPlace): boolean {
    return this.lettersAt(place).includes(lettersOf(text))
  }

  areOnPage(texts: readonly string[], page: number): boolean {
    const onPage = new Set(this.#onPage.get(page)?.map(({ letters }) => letters))
    return texts.every((text) => onPage.has(lettersOf(text)))
  }

  has(text: string): boolean {
    const finder = new Finder([patternOfRun(text)])
    return this.all.some((each) => finder.isIn(each.text))
  }
}

export function wordsShownIn(pages: readonly PageText[], finder: Finder): ShownWords {
  const shown = new ShownWords()
  pages.forEach((text, page) => shown.addAllIn(text, page, finder))
  return shown
}
