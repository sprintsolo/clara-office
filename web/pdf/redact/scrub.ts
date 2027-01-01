import {
  PDFDict,
  PDFHexString,
  PDFName,
  PDFStream,
  type PDFArray,
  type PDFDocument,
  type PDFObject,
} from 'pdf-lib'
import { isText, name, type Text } from '../compose/objects'
import { dropActionsWith } from './actions'
import { LeftoverError, type RedactedPlace } from './area'
import { contentOf, fill, replaced, unpacked, withContent, type Change } from './content'
import { knownPlacesIn, ownersIn, placeFinderOf, propertiesOf } from './file-places'
import type { Finder } from './finder'
import type { Kept } from './kept'
import { maskedMarkup } from './markup'
import { withoutWordsInMetadata } from './metadata'
import { isIdentifier, NewNames, readingWith, sortTrees, written } from './new-names'
import {
  contentAt,
  isData,
  isMarkup,
  kindOfStream,
  namesInContent,
  placesIn,
  saidByStream,
  textsBeside,
  type Place,
} from './said'
import { readingsOf } from './text-bytes'

export type Changed = { before: RedactedPlace; after: RedactedPlace | null }
function put(container: PDFDict | PDFArray, at: PDFName | number, value: PDFObject): void {
  if (container instanceof PDFDict) container.set(at as PDFName, value)
  else container.set(at as number, value)
}

const MAY_BE_MASKED = new Set(['RC', 'RV', 'V', 'DV', 'Contents', 'DS'])

class Scrubber {
  readonly touched = new Set<PDFDict>()
  readonly properties = new Map<string, string | null>()
  readonly #names: NewNames
  readonly #done = new Set<PDFObject>()

  constructor(
    readonly document: PDFDocument,
    readonly finder: Finder,
    readonly kept: Kept,
    readonly isField: (dict: PDFDict) => boolean,
  ) {
    this.#names = new NewNames(finder)
  }

  run(): void {
    const places = [...placesIn(this.document)]
    for (const place of places) {
      const isUsedAsName =
        place.value instanceof PDFName ||
        (isText(place.value) && isIdentifier(place, this.isField(place.dict)))
      if (place.at instanceof PDFName) this.#names.take(place.at)
      if (isUsedAsName) this.#names.take(place.value as PDFName | Text)
    }
    for (const place of places) this.clean(place)
    for (const place of places)
      if (place.at instanceof PDFName && place.within !== 'CharProcs')
        this.renameKey(place, place.container as PDFDict, place.at)
    sortTrees(this.document)
  }

  private clean(place: Place): void {
    const { container, at, value } = place
    if (place.under === 'DA' && isText(value)) this.cleanLook(place, value)
    const owner = contentAt(place)
    if (owner) return this.cleanContent(owner)
    if (isData(place)) return
    if (value instanceof PDFName) {
      const renamed = this.#names.forName(value)
      if (!renamed) return
      this.touch(place)
      put(container, at, renamed)
    } else if (isText(value)) this.cleanText(place, value)
    else if (value instanceof PDFStream && !this.#done.has(value)) {
      this.#done.add(value)
      this.cleanStream(place, value)
    }
  }

  private touch({ dict, at }: Place): void {
    if (dict === propertiesOf(this.document) && at instanceof PDFName)
      this.properties.set(at.decodeText(), at.decodeText())
    this.touched.add(dict)
  }

  private cleanText(place: Place, value: Text): void {
    const finder = this.kept.finderAt(place)
    const said = isMarkup(place)
      ? readingsOf(value.asBytes()).find((text) => maskedMarkup(text, finder) !== text)
      : readingWith(finder, value.asBytes())
    if (said === undefined) return
    this.touch(place)
    const { container, at } = place
    const masked = isMarkup(place)
      ? maskedMarkup(said, finder)
      : isIdentifier(place, this.isField(place.dict))
        ? this.#names.for(said)
        : finder.masked(said)
    if (masked !== undefined) put(container, at, written(masked))
    else place.dict.delete(name(place.under))
  }

  private cleanStream(place: Place, stream: PDFStream): void {
    const { container, at, under } = place
    if (kindOfStream(place, stream) === 'metadata') {
      const content = unpacked(stream)
      const { left, properties } = withoutWordsInMetadata(content, this.finder)
      for (const each of properties) this.properties.set(each, left ? each : null)
      if (left === content) return
      if (left) fill(stream, left)
      else if (container instanceof PDFDict) container.delete(at as PDFName)
      return
    }
    const finder = this.kept.finderAt(place)
    if (!saidByStream(place, stream).some((text) => finder.isIn(text))) return
    if (under === 'XFA' || !MAY_BE_MASKED.has(under))
      throw new LeftoverError(
        under === 'XFA'
          ? 'The file holds its form a second time, in the form of XFA, and what was removed is still written there'
          : `What was removed is still written in a part of the file that cannot be changed (${under})`,
        placeFinderOf(this.document)(place),
      )
    this.touch(place)
    const maskedIn = (text: string) =>
      isMarkup(place) ? maskedMarkup(text, finder) : finder.masked(text)
    const said = readingsOf(unpacked(stream)).find((text) => maskedIn(text) !== text)
    const masked = said && maskedIn(said)
    if (masked) fill(stream, written(masked).asBytes())
    else place.dict.delete(name(under))
  }

  private cleanLook({ container, at }: Place, look: Text): void {
    const content = look.asBytes()
    const names = this.newNamesIn(content)
    if (names.length)
      put(container, at, PDFHexString.of(Buffer.from(replaced(content, names)).toString('hex')))
  }

  private newNamesIn(content: Uint8Array): Change[] {
    return namesInContent(content).flatMap(({ name: each, start, end }) => {
      const renamed = this.#names.forName(each)
      return renamed ? { start, end, by: renamed.asString() } : []
    })
  }

  private cleanContent(owner: PDFDict | PDFStream): void {
    if (this.#done.has(owner)) return
    this.#done.add(owner)
    const content = contentOf(this.document, owner)
    const changes = this.newNamesIn(content)
    for (const { bytes, start, end, isComment, isSpoken } of textsBeside(content)) {
      const said = readingWith(this.finder, bytes)
      if (said === undefined || (isSpoken && this.kept.isShownBy(owner, said))) continue
      changes.push({ start, end, by: isComment ? '' : String(written(this.finder.masked(said))) })
    }
    if (!changes.length) return
    const left = replaced(content, changes)
    if (owner instanceof PDFStream) fill(owner, left)
    else
      owner.set(name('Contents'), withContent(this.document, this.document.context.obj({}), left))
  }

  private renameKey(place: Place, dict: PDFDict, key: PDFName): void {
    const renamed = this.#names.forName(key)
    const value = dict.get(key)
    if (!renamed || !value) return
    this.touch(place)
    dict.delete(key)
    dict.set(renamed, value)
    if (dict !== propertiesOf(this.document)) return
    this.properties.set(key.decodeText(), renamed.decodeText())
  }
}

export function scrub(document: PDFDocument, finder: Finder, kept: Kept): Changed[] {
  const known = knownPlacesIn(document)
  const owners = ownersIn(document, known)
  const isField = (dict: PDFDict) => 'field' in (known.get(dict) ?? {})
  const scrubber = new Scrubber(document, finder, kept, isField)
  for (const dict of dropActionsWith(document, finder)) {
    const place = known.get(dict)
    if (place && !('field' in place)) scrubber.touched.add(dict)
  }
  scrubber.run()

  const after = knownPlacesIn(document)
  const changed = Array.from(scrubber.touched, (dict) => owners.get(dict) ?? [])
    .flat()
    .map((dict): Changed => ({ before: known.get(dict)!, after: after.get(dict) ?? null }))
  for (const [before, property] of scrubber.properties)
    changed.push({ before: { property: before }, after: property ? { property } : null })
  return [...new Map(changed.map((each) => [JSON.stringify(each), each])).values()]
}
