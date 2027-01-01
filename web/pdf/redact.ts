import { PDFName, type PDFDocument } from 'pdf-lib'
import { MAX_REDACTION_REGIONS, redactPdf } from '../../apps/pdf/src/main/redaction'
import { keepOnlyShown } from './compose/shown'
import './names'
import { LeftoverError, type Area } from './redact/area'
import { cleanFiles } from './redact/attached'
import { readyForPdfium } from './redact/before-pdfium'
import { checkFinished } from './redact/check'
import { cutDrawings } from './redact/drawings'
import {
  dropLeftComments,
  dropPrivateData,
  dropSmallPictures,
  dropTagsOfGoneForms,
} from './redact/drop'
import { pagesThatUse, placeFinderOf } from './redact/file-places'
import { drawnFontsOf, drawTheSame, emptyFonts } from './redact/fonts'
import { keptIn, type ShownPlace } from './redact/kept'
import { dropNotes } from './redact/notes'
import { open } from './redact/open'
import { dropPagesOutside } from './redact/outside-pages'
import { compare, hasInk, withoutNextLines, type PageText } from './redact/reading'
import { around, hasMiddleOf, meet, type Rect } from './redact/rects'
import { scrub, type Changed } from './redact/scrub'
import { readPages } from './redact/shown-pages'
import { wordsShownIn, type ShownWords, type StillShown } from './redact/shown-words'
import { dropTitlesOfRemoved } from './redact/tag-titles'
import { unreadOn } from './redact/unread-letters'
import { hidesText, isUnreadOnPages, readUnseen, wordsIn, type Unseen } from './redact/unseen'
import { wordsToFind, type Words } from './redact/words'
import { dropWhatNothingRefersTo } from './unreferenced'
import { versionOf, writeLike } from './write'

export { LeftoverError, type Area, type RedactedPlace } from './redact/area'

export type RedactOptions = {
  elsewhere: 'refuse' | 'keep'
  unreadableFiles: 'refuse' | 'drop' | 'keep'
}
export type Redacted = {
  bytes: Uint8Array
  /** What was made black. An area stops at the letters of the next line, when it only touches them. */
  areas: Area[]
  stillShown: StillShown[]
  unread: ShownPlace[]
  changed: Changed[]
}

const CANNOT_REDACT = /redaction intersects an? (shared image|image Form XObject) on page (\d+)/
const REASONS = new Map([
  ['shared image', 'An area covers a picture that the file shows in more than one place'],
  ['image Form XObject', 'An area covers a drawing with a picture in it'],
])

async function withoutAreas(bytes: Uint8Array, areas: readonly Area[]): Promise<Uint8Array> {
  let left = bytes
  for (let start = 0; start < areas.length; start += MAX_REDACTION_REGIONS) {
    const some = areas.slice(start, start + MAX_REDACTION_REGIONS)
    try {
      left = await redactPdf(
        left,
        some.map(({ page, rect }) => ({ pageIndex: page, rect: [...rect] })),
      )
    } catch (error) {
      const [, what, page] = CANNOT_REDACT.exec(error instanceof Error ? error.message : '') ?? []
      if (!what) throw error
      throw new LeftoverError(`${REASONS.get(what)}, and nothing of it can be taken out`, [
        { page: Number(page) - 1 },
      ])
    }
  }
  return left
}

const BESIDE = 0.01
/** PDFium tells by the point where it starts whether a letter is in an area, when it does not know its shape. */
function withWholeLetters({ page, rect }: Area, { letters }: PageText): Area {
  const starts = letters.flatMap((letter): Rect[] => {
    const [x, y] = letter.ink
    if (hasInk(letter) || !hasMiddleOf(rect, letter.rect)) return []
    return [[x - BESIDE, y - BESIDE, x + BESIDE, y + BESIDE]]
  })
  return { page, rect: around([rect, ...starts]) }
}

const textsOf = (pages: readonly PageText[]) =>
  pages.flatMap(({ readings }) => readings.map(({ text }) => text))

function wordsGone(
  before: readonly PageText[],
  after: readonly PageText[],
  areas: readonly Area[],
) {
  const compared = before.map((text, index) => {
    const rects = areas.flatMap(({ page, rect }) => (page === index ? [rect] : []))
    return compare(text, after[index]!, rects)
  })
  const beside = compared.flatMap(({ removed }, page) =>
    [...removed].flatMap(({ rect, ink, isOver }) =>
      isOver ||
      areas.some((area) => area.page === page && [rect, ink].some((each) => meet(area.rect, each)))
        ? []
        : { page, rect },
    ),
  )
  if (beside.length)
    throw new LeftoverError('Letters that stand outside of the areas would change as well', beside)
  const unread = compared.flatMap(({ unread }, page) => unread.map(({ rect }) => ({ page, rect })))
  if (unread.length)
    throw new LeftoverError(
      'The file does not say which letters stand in the areas, so nobody can look for them in the rest of it',
      unread,
    )
  const gone = compared.flatMap(({ gone }) => gone)
  const pages = compared.map(({ left }) => left)
  const words = wordsToFind(gone, textsOf(pages))
  return { words, shown: wordsShownIn(pages, words.shown), unread: unreadOn(pages, words) }
}

function refuseShown({ places }: ShownWords): void {
  if (places.length)
    throw new LeftoverError('The pages show what is removed in other places as well', places)
}

function refuseUnread(places: readonly ShownPlace[]): void {
  if (places.length)
    throw new LeftoverError(
      'The pages show letters that the file does not name, and what is removed can be among them',
      places,
    )
}

/** Pages can take their fonts and pictures from the tree above them, and leave most of them unused. */
function dropUnused(document: PDFDocument): void {
  for (const { node } of document.getPages()) {
    const resources = node.Resources()
    if (resources) node.set(PDFName.Resources, resources)
  }
  const tree = document.catalog.Pages()
  tree.delete(PDFName.Resources)
  tree.traverse((node) => {
    if (node.has(PDFName.of('Kids'))) node.delete(PDFName.Resources)
  })
  keepOnlyShown(
    document,
    document.getPages().map(({ ref }) => ref),
  )
  dropWhatNothingRefersTo(document)
}

function dropUnseen(
  document: PDFDocument,
  unseen: readonly Unseen[],
  words: Words,
  shown: ShownWords,
): ShownPlace[] {
  const placesOf = placeFinderOf(document)
  const unread: ShownPlace[] = []
  for (const each of unseen) {
    const { pages, look, place } = each
    const said = wordsIn(each, words)
    if (isUnreadOnPages(each, words)) unread.push(...Array.from(pages, (page) => ({ page })))
    if (look && hidesText(each)) look.remove()
    if (!said.length) continue
    if (look) {
      if (!look.isShown || !look.at || !shown.areOnPage(said, look.at.page)) look.remove()
      continue
    }
    if (place)
      throw new LeftoverError(
        `What is removed is also in a drawing or a page that is kept aside (${place.under})`,
        placesOf(place),
      )
    for (const page of pages) for (const word of said) shown.add(word, { page })
  }
  return unread
}

export async function redactForGood(
  bytes: Uint8Array,
  given: readonly Area[],
  { elsewhere, unreadableFiles }: RedactOptions,
): Promise<Redacted> {
  const source = await open(bytes)
  const covered = new Set(given.map(({ page }) => page))
  const before = await readPages(bytes, source, covered)
  if (given.some(({ page }) => !before[page]))
    throw new RangeError('An area is on a page that the file does not have')
  const areas = given.map(({ page, rect }) => ({
    page,
    rect: withoutNextLines(rect, before[page]!.letters),
  }))
  const fontsBefore = drawnFontsOf(source)
  const whole = areas.map((area) => withWholeLetters(area, before[area.page]!))
  const { ready, pictures } = await readyForPdfium(bytes, areas)
  const cut = await withoutAreas(ready, whole)
  const document = await open(cut)
  const { words, shown, unread } = wordsGone(before, await readPages(cut, document), areas)
  if (elsewhere === 'refuse') {
    refuseShown(shown)
    refuseUnread(unread)
  }

  const ways = dropPagesOutside(document)
  dropPrivateData(document)
  dropSmallPictures(document, covered)
  dropTitlesOfRemoved(document)
  await cutDrawings(document, areas)
  dropLeftComments(document)
  dropUnused(document)
  dropTagsOfGoneForms(document)
  const unseen = await readUnseen(document)
  unread.push(...dropUnseen(document, unseen, words, shown))
  if (elsewhere === 'refuse') {
    refuseShown(shown)
    refuseUnread(unread)
  }
  dropWhatNothingRefersTo(document)
  const files = await cleanFiles(document, words.hidden, unreadableFiles)
  const { changed: signatures } = dropNotes(document, words.hidden)
  const texts = scrub(document, words.hidden, keptIn(document, words, shown, unseen))
  dropWhatNothingRefersTo(document)
  const fonts = await emptyFonts(document, fontsBefore)
  dropWhatNothingRefersTo(document)

  const finished = await writeLike(bytes, document, versionOf(source))
  const mayHaveUnreadableFiles = unreadableFiles === 'keep'
  const expected = { areas, pictures, words, shown, unread, mayHaveUnreadableFiles }
  const left = await checkFinished(finished, expected)
  if (!(await drawTheSame(cut, finished, fonts)))
    throw new LeftoverError(
      'A font cannot be cleaned of the removed letters without changing the others',
      pagesThatUse(document, new Set(fonts.map((font) => document.context.lookup(font)!))),
    )
  return {
    bytes: finished,
    areas,
    stillShown: left.all,
    unread,
    changed: [...ways, ...files, ...signatures, ...texts],
  }
}
