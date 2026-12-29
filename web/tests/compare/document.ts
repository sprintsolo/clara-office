import { extname, join } from 'node:path'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { unzipSync } from 'fflate'
import {
  deckDifferences,
  differentParts,
  layoutDifferences,
  workbookDifferences,
  type DeckSnapshot,
  type Difference,
  type WorkbookSnapshot,
} from './differences.ts'
import { deckPictures, editDeck, readDeck, settleDeck } from './deck.ts'
import {
  goToFirstParagraph,
  readLayout,
  settle,
  showAt100Percent,
  type EditorWindow,
  type Layout,
  type Outcome,
} from './layout.ts'
import { comparePictures, enlargeCanvas, picturesOf, type PictureDifference } from './pictures.ts'
import { problemsAddedBySaving } from './schema.ts'
import { editorFor, type Editor, type Side } from './sides.ts'
import {
  editWorkbook,
  installLongTaskObserver,
  readWorkbook,
  settleWorkbook,
  workbookCellCount,
  workbookPictures,
} from './workbook.ts'

const TYPED = ' compared 비교'
const MOMENT_OF_SAVING = new Date('2026-01-02T03:04:05Z')
const LONGEST_VISIT = 10 * 60_000
export const LARGE_DOCUMENT_BYTES = 150_000

export function uncompressedBytes(bytes: Uint8Array): number {
  let total = 0
  try {
    unzipSync(bytes, {
      filter({ originalSize }) {
        total += originalSize
        return false
      },
    })
    return total
  } catch {
    return bytes.byteLength
  }
}

export const isLargeDocument = (file: string): boolean =>
  uncompressedBytes(readFileSync(file)) >= LARGE_DOCUMENT_BYTES

function disableSpellcheck(): void {
  try {
    localStorage.setItem('aidocs.spellcheck', '0')
  } catch {
    return
  }
}

interface Visit {
  version: string
  outcome: Outcome
  layout?: Layout
  workbook?: WorkbookSnapshot
  workbookAfterEdit?: WorkbookSnapshot
  deck?: DeckSnapshot
  pictures: Buffer[]
  saved?: Buffer
}

async function visitWord(side: Side, file: string): Promise<Visit> {
  const { page, version, save, close } = await side.open(file, { before: disableSpellcheck })
  const giveUp = setTimeout(() => void close(), LONGEST_VISIT)
  try {
    await enlargeCanvas(page)
    const outcome = await settle(page)
    if (!outcome.opened) return { version, outcome, pictures: [] }
    await showAt100Percent(page)
    const layout = await readLayout(page)
    const pictures = await picturesOf(page, layout.sheets)
    if (await goToFirstParagraph(page)) await page.keyboard.type(TYPED)
    const edited = await page.evaluate(() => (window as EditorWindow).__aidocs!.edited())
    if (!edited) return { version, outcome, layout, pictures }
    await page.clock.setFixedTime(MOMENT_OF_SAVING)
    return { version, outcome, layout, pictures, saved: await save() }
  } finally {
    clearTimeout(giveUp)
    await close()
  }
}

async function visitWorkbook(side: Side, file: string): Promise<Visit> {
  const { page, version, openedAt, save, close } = await side.open(file, {
    before: installLongTaskObserver,
  })
  const giveUp = setTimeout(() => void close(), LONGEST_VISIT)
  try {
    const outcome = await settleWorkbook(page, openedAt)
    if (!outcome.opened) return { version, outcome, pictures: [] }
    const workbook = await readWorkbook(page)
    const pictures = await workbookPictures(page)
    await editWorkbook(page, workbook)
    const workbookAfterEdit = await readWorkbook(page)
    return { version, outcome, workbook, workbookAfterEdit, pictures, saved: await save() }
  } finally {
    clearTimeout(giveUp)
    await close()
  }
}

async function visitDeck(side: Side, file: string): Promise<Visit> {
  const { page, version, save, close } = await side.open(file)
  const giveUp = setTimeout(() => void close(), LONGEST_VISIT)
  try {
    await enlargeCanvas(page)
    const outcome = await settleDeck(page)
    if (!outcome.opened) return { version, outcome, pictures: [] }
    const deck = await readDeck(page)
    const pictures = await deckPictures(page, deck)
    const edited = await editDeck(page, deck)
    if (!edited) return { version, outcome, deck, pictures }
    return { version, outcome, deck, pictures, saved: await save() }
  } finally {
    clearTimeout(giveUp)
    await close()
  }
}

export interface Report {
  editor: Editor
  versions: string[]
  shows: string[]
  pages: number[]
  lines: number[]
  cells?: number[]
  shareOfDifferentPixels: number[]
  partsChangedBySaving: string[][]
  differences: Difference[]
}

function savedFileDifferences(
  editor: Editor,
  original: Buffer,
  desktop: Buffer | undefined,
  browser: Buffer | undefined,
): Difference[] {
  if (!desktop && !browser)
    return [{ kind: 'saved file', what: 'not compared: neither side lets it be edited' }]
  if (!desktop || !browser)
    return [
      { kind: 'saved file', what: `only the ${desktop ? 'desktop' : 'browser'} lets it be edited` },
    ]
  return [
    ...differentParts(desktop, browser).map(({ part, at }) => ({
      kind: 'saved file' as const,
      what: `${part} ${at}`,
    })),
    ...problemsAddedBySaving(original, browser, editor).map(({ part, message }) => ({
      kind: 'schema' as const,
      what: `${part} ${message}`,
    })),
  ]
}

const PICTURE_LABEL: Record<Editor, string> = {
  docs: 'page',
  sheets: 'sheet',
  slides: 'slide',
}

export async function compareDocument(
  file: string,
  sides: [desktop: Side, browser: Side],
  folder: string,
  options: { sequential?: boolean } = {},
): Promise<Report> {
  const editor = editorFor(file)
  rmSync(folder, { recursive: true, force: true })
  mkdirSync(folder, { recursive: true })
  const visit = editor === 'docs' ? visitWord : editor === 'sheets' ? visitWorkbook : visitDeck
  const both: [Visit, Visit] = options.sequential
    ? [await visit(sides[0], file), await visit(sides[1], file)]
    : await Promise.all([visit(sides[0], file), visit(sides[1], file)])
  const [desktop, browser] = both
  const original = readFileSync(file)
  const differences: Difference[] = []

  const shows = both.map(({ outcome }) => (outcome.opened ? 'the document' : outcome.shows))
  if (shows[0] !== shows[1])
    differences.push({ kind: 'opening', what: `${shows[0]}, here ${shows[1]}` })
  if (desktop.layout && browser.layout)
    differences.push(...layoutDifferences(desktop.layout, browser.layout))
  if (desktop.workbook && browser.workbook)
    differences.push(
      ...workbookDifferences(desktop.workbook, browser.workbook, 'calculated values'),
    )
  if (desktop.workbookAfterEdit && browser.workbookAfterEdit)
    differences.push(
      ...workbookDifferences(
        desktop.workbookAfterEdit,
        browser.workbookAfterEdit,
        'calculated values after edit',
      ),
    )
  if (desktop.deck && browser.deck) differences.push(...deckDifferences(desktop.deck, browser.deck))

  const label = PICTURE_LABEL[editor]
  const count = Math.max(desktop.pictures.length, browser.pictures.length)
  const pictures: Omit<PictureDifference, 'picture'>[] = []
  for (let index = 0; index < count; index++)
    pictures.push(
      comparePictures(desktop.pictures.shift(), browser.pictures.shift(), folder, index + 1, label),
    )
  const different = pictures.flatMap(({ isReal, share }, index) =>
    isReal ? [`${label} ${index + 1} ${(share * 100).toFixed(3)}%`] : [],
  )
  if (different.length) differences.push({ kind: 'pictures', what: different.join(', ') })

  const extension = extname(file).toLowerCase()
  if (desktop.saved) writeFileSync(join(folder, `saved-desktop${extension}`), desktop.saved)
  if (browser.saved) writeFileSync(join(folder, `saved-browser${extension}`), browser.saved)
  if (desktop.outcome.opened && browser.outcome.opened)
    differences.push(...savedFileDifferences(editor, original, desktop.saved, browser.saved))

  const pages =
    editor === 'docs'
      ? both.map(({ layout }) => layout?.pages.length ?? 0)
      : editor === 'sheets'
        ? both.map(({ workbook }) => workbook?.sheets.length ?? 0)
        : both.map(({ deck }) => deck?.slides.length ?? 0)
  const lines =
    editor === 'docs'
      ? both.map(({ layout }) => layout?.lines.length ?? 0)
      : editor === 'slides'
        ? both.map(
            ({ deck }) => deck?.slides.reduce((sum, slide) => sum + slide.nodes.length, 0) ?? 0,
          )
        : [0, 0]
  const cells =
    editor === 'sheets'
      ? both.map(({ workbook }) => (workbook ? workbookCellCount(workbook) : 0))
      : undefined

  const report: Report = {
    editor,
    versions: both.map(({ version }) => version),
    shows,
    pages,
    lines,
    ...(cells ? { cells } : {}),
    shareOfDifferentPixels: pictures.map(({ share }) => share),
    partsChangedBySaving: both.map(({ saved }) =>
      saved ? differentParts(original, saved).map(({ part }) => part) : [],
    ),
    differences,
  }
  const detail =
    editor === 'docs'
      ? { layouts: both.map(({ layout }) => layout) }
      : editor === 'sheets'
        ? {
            sheets: both.map(({ workbook }) => workbook?.sheets.map(({ name }) => name) ?? []),
          }
        : { decks: both.map(({ deck }) => deck) }
  writeFileSync(join(folder, 'report.json'), JSON.stringify({ ...report, ...detail }, null, 1))
  return report
}
