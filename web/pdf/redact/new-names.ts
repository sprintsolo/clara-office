import { PDFArray, PDFHexString, PDFName, type PDFDocument } from 'pdf-lib'
import { beforeEnding } from '../compose/attachments'
import { at, dictAt, entriesOf, freeName, name, setNames, type Text } from '../compose/objects'
import { MASK, type Finder } from './finder'
import { isTagId, saidByName, type Place } from './said'
import { readingsOf } from './text-bytes'

const isKeyInTree = ({ container, under, at: index }: Place) =>
  container instanceof PDFArray && under === 'Names' && Number(index) % 2 === 0
const isNameOfFile = ({ dict, under }: Place) =>
  (under === 'F' || under === 'UF') && dict.has(name('EF'))
const HAS_ENDING = /\.\w{1,5}$/
const LEADS_THERE = new Set(['Dest', 'D', 'Fields', 'Headers', 'Limits'])
const HIDES = name('Hide')

export const isIdentifier = (place: Place, isField: boolean): boolean =>
  LEADS_THERE.has(place.under) ||
  isTagId(place) ||
  isKeyInTree(place) ||
  isNameOfFile(place) ||
  (place.under === 'T' && (isField || at(place.dict, 'S') === HIDES))

export class NewNames {
  readonly #given = new Map<string, string>()
  readonly #taken = new Set<string>()

  constructor(readonly finder: Finder) {}

  take(name: PDFName | Text): void {
    for (const text of readingsOf(name.asBytes())) this.#taken.add(text)
  }

  for(text: string): string {
    const given = this.#given.get(text)
    if (given !== undefined) return given
    const isTaken = (wanted: string) =>
      [wanted, inName(wanted)].some((each) => this.#taken.has(each))
    const after = freeName(
      this.finder.masked(text),
      isTaken,
      HAS_ENDING.test(text) ? beforeEnding : undefined,
    )
    this.#taken.add(after)
    this.#given.set(text, after)
    return after
  }

  forName(each: PDFName): PDFName | undefined {
    const said = saidByName(each).find((text) => this.finder.isIn(text))
    return said === undefined ? undefined : asName(this.for(said))
  }
}

/** Programs read a name as UTF-8 (ISO 32000-2, 7.3.5) or as PDFDocEncoding, and this is the same in both. */
const inName = (text: string) => text.replaceAll(MASK, '***')
/** pdf-lib takes a letter for each byte of a name. */
const asName = (text: string): PDFName =>
  name(Buffer.from(inName(text), 'utf8').toString('latin1').replaceAll('#', '#23'))

export const written = (text: string) => PDFHexString.fromText(text)

export function sortTrees({ catalog }: PDFDocument): void {
  const names = dictAt(catalog, 'Names')
  for (const key of names?.keys() ?? []) {
    const kind = key.decodeText()
    const entries = entriesOf(dictAt(names, kind), 'Names')
    if (entries.length) setNames(names!, kind, entries)
  }
  const tags = dictAt(catalog, 'StructTreeRoot')
  const byId = entriesOf(dictAt(tags, 'IDTree'), 'Names')
  if (byId.length) setNames(tags!, 'IDTree', byId)
}

export function readingWith(finder: Finder, bytes: Uint8Array): string | undefined {
  let [best, most]: [string | undefined, number] = [undefined, 0]
  for (const text of readingsOf(bytes)) {
    const found = finder.find(text).reduce((sum, { start, end }) => sum + end - start, 0)
    if (found > most) [best, most] = [text, found]
  }
  return best
}
