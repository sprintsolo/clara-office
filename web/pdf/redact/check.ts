import { PDFRawStream, type PDFDocument, type PDFObject } from 'pdf-lib'
import { isText } from '../compose/objects'
import { dropWhatNothingRefersTo } from '../unreferenced'
import { LeftoverError, type Area, type RedactedPlace } from './area'
import { lookIntoFiles } from './attached'
import { areInCommonName, areInMarkup, searchFor } from './bytes-of-words'
import { unpacked } from './content'
import { copiesOf, type Picture } from './copies'
import { cutDrawings } from './drawings'
import { placeFinderOf } from './file-places'
import { keptIn, type ShownPlace } from './kept'
import { open, versionsOf } from './open'
import { pagesOutsideOf } from './outside-pages'
import { dropNotes } from './notes'
import { isSeenIn, type PageText } from './reading'
import { isPicture, kindOfStream, placesIn, saidIn, type Place } from './said'
import { readPages } from './shown-pages'
import { wordsShownIn, type ShownWords } from './shown-words'
import { unpackedIfPossible } from './text-bytes'
import { unreadOn } from './unread-letters'
import { hidesText, isUnreadOnPages, readUnseen, wordsIn } from './unseen'
import type { Words } from './words'

export type Expected = {
  areas: readonly Area[]
  pictures: readonly Picture[]
  words: Words
  shown: ShownWords
  unread: readonly ShownPlace[]
  mayHaveUnreadableFiles: boolean
}

const fail = (what: string, places: readonly RedactedPlace[] = []): never => {
  throw new LeftoverError(`The new file was not made: ${what}`, places)
}

function checkAreas(pages: readonly PageText[], areas: readonly Area[]): void {
  for (const { page, rect } of areas) {
    if (pages[page]!.letters.some((letter) => isSeenIn(letter, rect)))
      fail('text still stands in an area', [{ page, rect }])
  }
}

function checkShown(found: ShownWords, { shown }: Expected): void {
  const more = found.all.flatMap(({ text, places }) =>
    places.filter((place) => !shown.isAt(text, place)),
  )
  if (more.length) fail('the pages show what was removed', more)
}

function checkUnread(found: readonly ShownPlace[], { unread }: Expected): void {
  const more = found.filter(({ page }) => !unread.some((each) => each.page === page))
  if (more.length) fail('the pages show letters that it does not name', more)
}

async function checkRest(
  document: PDFDocument,
  expected: Expected,
  found: ShownWords,
): Promise<void> {
  const { words, shown } = expected
  const { hidden } = words
  const unseen = await readUnseen(document)
  const kept = keptIn(document, words, shown, unseen)
  const placesOf = placeFinderOf(document)
  for (const { place, texts, spokenIn } of saidIn(document)) {
    const finder = kept.finderAt(place)
    if (texts.some((text) => finder.isIn(text) && !(spokenIn && kept.isShownBy(spokenIn, text))))
      fail(`what was removed is still written in the file (${place.under})`, placesOf(place))
  }
  if (pagesOutsideOf(document).length) fail('it has a page that is not in the list of its pages')
  for (const each of unseen) {
    const { pages, look, place } = each
    if (hidesText(each))
      fail(
        `nobody can tell what a part of it says that no page shows (${place?.under ?? 'AP'})`,
        place ? placesOf(place) : look?.at && [look.at],
      )
    if (isUnreadOnPages(each, words))
      checkUnread(
        Array.from(pages, (page) => ({ page })),
        expected,
      )
    const said = wordsIn(each, words)
    if (look?.at && look.isShown && shown.areOnPage(said, look.at.page)) continue
    if (!said.length) continue
    if (place)
      fail(
        `what was removed is still in a drawing that no page shows (${place.under})`,
        placesOf(place),
      )
    const places = Array.from(pages, (page) => ({ page }))
    const isShown = (place: ShownPlace) => said.every((word) => shown.isAt(word, place))
    if (look || !places.length || !places.every(isShown))
      fail('what was removed is still in a drawing', places)
    for (const place of places) for (const word of said) found.add(word, place)
  }
  for (const { attached, verdict } of await lookIntoFiles(document, hidden))
    if (verdict === 'has a word' || (verdict !== 'clean' && !expected.mayHaveUnreadableFiles))
      fail('what was removed can still be in an attached file', attached.places)
}

type Bytes = { bytes: Uint8Array; hasNames: boolean; place: Place }
function* bytesIn(document: PDFDocument, isAttachedLeftOut: boolean): Generator<Bytes> {
  const read = new Set<PDFObject>()
  for (const place of placesIn(document)) {
    const { value } = place
    if (isText(value)) yield { bytes: value.asBytes(), hasNames: false, place }
    if (!(value instanceof PDFRawStream) || read.has(value)) continue
    read.add(value)
    const kind = kindOfStream(place, value)
    if (kind === 'attached' && isAttachedLeftOut) continue
    const bytes = isPicture(value)
      ? value.contents
      : kind === 'data'
        ? (unpackedIfPossible(value) ?? value.contents)
        : unpacked(value)
    yield { bytes, hasNames: kind === 'content', place }
  }
}

function checkBytes(bytes: Uint8Array, document: PDFDocument, expected: Expected): void {
  const runs = expected.words.runs
    .map((run) => run.trim().replace(/\s+/g, ' '))
    .filter((run) => !expected.shown.has(run))
  const search = searchFor(runs)
  const isIn = ({ bytes, hasNames }: Omit<Bytes, 'place'>) =>
    search(bytes, (...found) => areInMarkup(...found) || (hasNames && areInCommonName(...found)))
  if (isIn({ bytes, hasNames: true })) fail('what was removed is still in the bytes of the file')
  for (const each of bytesIn(document, expected.mayHaveUnreadableFiles))
    if (isIn(each))
      fail(
        'what was removed is still in the bytes of the file',
        placeFinderOf(document)(each.place),
      )
}

export async function checkFinished(bytes: Uint8Array, expected: Expected): Promise<ShownWords> {
  const document = await open(bytes)
  const pages = await readPages(bytes, document)
  checkAreas(pages, expected.areas)
  const found = wordsShownIn(pages, expected.words.shown)
  checkShown(found, expected)
  checkUnread(unreadOn(pages, expected.words), expected)

  const count = document.context.enumerateIndirectObjects().length
  dropWhatNothingRefersTo(document)
  if (document.context.enumerateIndirectObjects().length < count)
    fail('it holds parts that nothing uses')
  if (versionsOf(bytes).length !== 1) fail('it holds an earlier version of itself')
  await checkRest(document, expected, found)
  checkBytes(bytes, document, expected)
  if (dropNotes(document, expected.words.hidden).count)
    fail('a picture, a font or a signature still says what was removed')
  const drawn = await cutDrawings(document, expected.areas)
  if (drawn.count) fail('a drawing still goes on in an area')
  const copies = copiesOf(expected.pictures, document, drawn.pictures)
  if (copies) fail('it still has a picture that an area covers', copies)
  return found
}
