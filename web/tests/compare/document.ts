import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { differentParts, layoutDifferences, type Difference } from './differences.ts'
import {
  goToFirstParagraph,
  readLayout,
  settle,
  showAt100Percent,
  type EditorWindow,
  type Layout,
  type Outcome,
} from './layout.ts'
import { comparePictures, enlargeCanvas, picturesOf } from './pictures.ts'
import { problemsAddedBySaving } from './schema.ts'
import type { Side } from './sides.ts'

const TYPED = ' compared 비교'
const MOMENT_OF_SAVING = new Date('2026-01-02T03:04:05Z')
const LONGEST_VISIT = 10 * 60_000

interface Visit {
  version: string
  outcome: Outcome
  layout?: Layout
  pictures: Buffer[]
  saved?: Buffer
}

async function visit(side: Side, file: string): Promise<Visit> {
  const { page, version, save, close } = await side.open(file)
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

export interface Report {
  versions: string[]
  /** The document, or the text of the dialog in its place. */
  shows: string[]
  pages: number[]
  lines: number[]
  shareOfDifferentPixels: number[]
  partsChangedBySaving: string[][]
  differences: Difference[]
}

function savedFileDifferences(
  original: Buffer,
  desktop: Buffer | undefined,
  browser: Buffer | undefined,
): Difference[] {
  if (!desktop && !browser)
    return [{ kind: 'saved file', what: 'not compared: neither side lets the text be typed' }]
  if (!desktop || !browser)
    return [
      { kind: 'saved file', what: `only the ${desktop ? 'desktop' : 'browser'} lets it be typed` },
    ]
  return [
    ...differentParts(desktop, browser).map(({ part, at }) => ({
      kind: 'saved file' as const,
      what: `${part} ${at}`,
    })),
    ...problemsAddedBySaving(original, browser).map(({ part, message }) => ({
      kind: 'schema' as const,
      what: `${part} ${message}`,
    })),
  ]
}

export async function compareDocument(
  file: string,
  sides: [desktop: Side, browser: Side],
  folder: string,
): Promise<Report> {
  rmSync(folder, { recursive: true, force: true })
  mkdirSync(folder, { recursive: true })
  const both = await Promise.all([visit(sides[0], file), visit(sides[1], file)])
  const [desktop, browser] = both
  const original = readFileSync(file)
  const differences: Difference[] = []

  const shows = both.map(({ outcome }) => (outcome.opened ? 'the document' : outcome.shows))
  if (shows[0] !== shows[1])
    differences.push({ kind: 'opening', what: `${shows[0]}, here ${shows[1]}` })
  if (desktop.layout && browser.layout)
    differences.push(...layoutDifferences(desktop.layout, browser.layout))

  const count = Math.max(desktop.pictures.length, browser.pictures.length)
  const pictures = Array.from({ length: count }, (_, index) =>
    comparePictures(desktop.pictures[index], browser.pictures[index], folder, index + 1),
  )
  const different = pictures.flatMap(({ isReal, share }, index) =>
    isReal ? [`page ${index + 1} ${(share * 100).toFixed(3)}%`] : [],
  )
  if (different.length) differences.push({ kind: 'pictures', what: different.join(', ') })

  if (desktop.saved) writeFileSync(join(folder, 'saved-desktop.docx'), desktop.saved)
  if (browser.saved) writeFileSync(join(folder, 'saved-browser.docx'), browser.saved)
  if (desktop.layout && browser.layout)
    differences.push(...savedFileDifferences(original, desktop.saved, browser.saved))

  const report: Report = {
    versions: both.map(({ version }) => version),
    shows,
    pages: both.map(({ layout }) => layout?.pages.length ?? 0),
    lines: both.map(({ layout }) => layout?.lines.length ?? 0),
    shareOfDifferentPixels: pictures.map(({ share }) => share),
    partsChangedBySaving: both.map(({ saved }) =>
      saved ? differentParts(original, saved).map(({ part }) => part) : [],
    ),
    differences,
  }
  const layouts = both.map(({ layout }) => layout)
  writeFileSync(join(folder, 'report.json'), JSON.stringify({ ...report, layouts }, null, 1))
  return report
}
