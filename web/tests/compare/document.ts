import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { readFileSync } from 'node:fs'
import { differentParts, layoutDifferences, type Difference } from './differences.ts'
import {
  goToFirstParagraph,
  readLayout,
  settle,
  type EditorWindow,
  type Layout,
  type Outcome,
} from './layout.ts'
import { comparePictures, enlargeCanvas, picturesOf } from './pictures.ts'
import { problemsAddedBySaving } from './schema.ts'
import type { Side } from './sides.ts'

const TYPED = ' compared 비교'
const MOMENT_OF_SAVING = new Date('2026-01-02T03:04:05Z')
/** The share of a page's pixels that may differ. */
const PICTURE_TOLERANCE = 0

interface Visit {
  version: string
  outcome: Outcome
  layout?: Layout
  pictures: Buffer[]
  saved?: Buffer
}

async function visit(side: Side, file: string): Promise<Visit> {
  const { page, version, save, close } = await side.open(file)
  try {
    await enlargeCanvas(page)
    const outcome = await settle(page)
    if (!outcome.opened) return { version, outcome, pictures: [] }
    const layout = await readLayout(page)
    const pictures = await picturesOf(page, layout.sheets)
    if (await goToFirstParagraph(page)) await page.keyboard.type(TYPED)
    const edited = await page.evaluate(() => (window as EditorWindow).__aidocs!.edited())
    if (!edited) return { version, outcome, layout, pictures }
    await page.clock.setFixedTime(MOMENT_OF_SAVING)
    return { version, outcome, layout, pictures, saved: await save() }
  } finally {
    await close()
  }
}

export interface Report {
  versions: string[]
  /** What each side shows: the document, or the text of a dialog in its place. */
  shows: string[]
  pages: number[]
  lines: number[]
  /** The share of different pixels on each page. */
  pictures: number[]
  /** The parts of the file that the edit and the saving changed, on each side. */
  changed: string[][]
  differences: Difference[]
}

export async function compareDocument(
  file: string,
  sides: [desktop: Side, browser: Side],
  folder: string,
): Promise<Report> {
  rmSync(folder, { recursive: true, force: true })
  mkdirSync(folder, { recursive: true })
  const [desktop, browser] = await Promise.all(sides.map((side) => visit(side, file)))
  const differences: Difference[] = []
  const both = [desktop!, browser!]
  const shows = both.map(({ outcome }) => (outcome.opened ? 'the document' : outcome.shows))
  if (shows[0] !== shows[1])
    differences.push({ kind: 'opening', what: `${shows[0]}, here ${shows[1]}` })
  if (desktop!.layout && browser!.layout)
    differences.push(...layoutDifferences(desktop!.layout, browser!.layout))

  const count = Math.max(...both.map(({ pictures }) => pictures.length))
  const pictures = Array.from({ length: count }, (_, index) =>
    comparePictures(desktop!.pictures[index], browser!.pictures[index], folder, index + 1),
  )
  const different = pictures.flatMap((share, index) =>
    share > PICTURE_TOLERANCE ? [`page ${index + 1} ${(share * 100).toFixed(3)}%`] : [],
  )
  if (different.length) differences.push({ kind: 'pictures', what: different.join(', ') })

  const original = readFileSync(file)
  for (const [index, name] of ['desktop', 'browser'].entries())
    if (both[index]!.saved) writeFileSync(join(folder, `saved-${name}.docx`), both[index]!.saved!)
  if (desktop!.saved && browser!.saved) {
    for (const { part, at } of differentParts(desktop!.saved, browser!.saved))
      differences.push({ kind: 'saved file', what: `${part} ${at}` })
  } else if (desktop!.saved || browser!.saved)
    differences.push({
      kind: 'saved file',
      what: `only the ${desktop!.saved ? 'desktop' : 'browser'} let the text be typed`,
    })
  if (browser!.saved)
    for (const { part, message } of problemsAddedBySaving(original, browser!.saved))
      differences.push({ kind: 'schema', what: `${part} ${message}` })

  const report: Report = {
    versions: both.map(({ version }) => version),
    shows,
    pages: both.map(({ layout }) => layout?.pages.length ?? 0),
    lines: both.map(({ layout }) => layout?.lines.length ?? 0),
    pictures,
    changed: both.map(({ saved }) =>
      saved ? differentParts(original, saved).map(({ part }) => part) : [],
    ),
    differences,
  }
  writeFileSync(
    join(folder, 'report.json'),
    JSON.stringify({ ...report, layouts: both.map(({ layout }) => layout) }, null, 1),
  )
  return report
}
