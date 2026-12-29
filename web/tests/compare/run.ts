import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { loadavg } from 'node:os'
import { join, relative, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { compareDocument, isLargeDocument, type Report } from './document.ts'
import { generatedOfficeSamples } from './generated.ts'
import { judge, type Judged } from './known.ts'
import {
  browser,
  checkBuilds,
  desktop,
  editorFor,
  repository,
  type Editor,
  type Side,
} from './sides.ts'
import { measure, measureDownload } from './speed.ts'
import { table, type Measurements } from './table.ts'

const AT_ONCE = 2
const ROUNDS = 3

type Sides = [desktop: Side, browser: Side]
const results = join(repository, 'web/test-results/compare')
const wordSamples = ['reviewed', 'long-text', 'long'].map((name) =>
  join(repository, `web/tests/samples/${name}.docx`),
)
const named = (file: string) => relative(repository, file)

function speedSamples(only?: Editor): string[] {
  const list: string[] = []
  if (!only || only === 'docs') list.push(...wordSamples)
  if (!only || only === 'sheets' || only === 'slides') {
    const generated = generatedOfficeSamples()
    if (!only || only === 'sheets')
      list.push(
        join(repository, 'web/tests/samples/sales.xlsx'),
        generated.formula200k,
        generated.large10mb,
      )
    if (!only || only === 'slides') list.push(generated.slides100, generated.photos60)
  }
  return list
}

const PATTERNS: Record<Editor, string> = {
  docs: '*.docx',
  sheets: '*.xlsx',
  slides: '*.pptx',
}

function everyDocument(only?: Editor): string[] {
  const patterns = only ? [PATTERNS[only]] : Object.values(PATTERNS)
  return execFileSync('git', ['ls-files', '-z', ...patterns], {
    cwd: repository,
    encoding: 'utf8',
  })
    .split('\0')
    .filter(Boolean)
    .map((file) => join(repository, file))
}

function factsOf({ editor, shows, pages, lines, cells, ...report }: Report): string[] {
  if (shows.every((what) => what !== 'the document'))
    return [`no page to compare, both show a dialog: ${shows[1]}`]
  const share = Math.max(0, ...report.shareOfDifferentPixels) * 100
  const changed = report.partsChangedBySaving.map((parts) => parts.join(', ') || 'nothing')
  const unit = editor === 'docs' ? 'pages' : editor === 'sheets' ? 'sheets' : 'slides'
  const detail =
    editor === 'docs'
      ? `, ${lines.join(' and ')} lines`
      : editor === 'sheets'
        ? `, ${(cells ?? [0, 0]).join(' and ')} cells`
        : `, ${lines.join(' and ')} elements`
  return [
    `desktop and browser: ${pages.join(' and ')} ${unit}${detail}, ` +
      `at most ${share.toFixed(4)}% of a ${unit.slice(0, -1)}'s pixels differ`,
    `saving changed ${changed.join(' and ')}`,
  ]
}

async function compareAll(files: string[], sides: Sides): Promise<boolean> {
  const all = new Map<string, Judged>()
  const runOne = async (file: string, sequential: boolean) => {
    const name = named(file)
    const folder = join(results, name.replaceAll('/', '--'))
    const report = await compareDocument(file, sides, folder, { sequential }).catch(
      (error: Error) => error,
    )
    const failed = report instanceof Error
    const judged = failed
      ? { explained: [], problems: [`not compared: ${report.message}`] }
      : judge(name, report.differences)
    all.set(name, judged)
    const { explained, problems } = judged
    const known = explained.map(({ difference, reason }) => `known: ${difference} (${reason})`)
    const none = explained.length + problems.length ? [] : ['no difference']
    const facts = failed ? [] : factsOf(report)
    console.log([`\n${name}`, ...facts, ...known, ...problems, ...none].join('\n  '))
  }
  const normal: string[] = []
  const large: string[] = []
  for (const file of files) (isLargeDocument(file) ? large : normal).push(file)
  const work = async () => {
    for (let file = normal.shift(); file; file = normal.shift()) await runOne(file, false)
  }
  await Promise.all(Array.from({ length: Math.min(AT_ONCE, normal.length) }, work))
  for (const file of large) await runOne(file, true)
  writeFileSync(join(results, 'differences.json'), JSON.stringify(Object.fromEntries(all), null, 1))
  const count = (which: keyof Judged) =>
    [...all.values()].filter((judged) => judged[which].length).length
  console.log(
    `\n${all.size} files, ${count('explained')} with a known difference, ` +
      `${count('problems')} with another\nPictures and saved files: ${named(results)}`,
  )
  return !count('problems')
}

async function measureAll(
  files: string[],
  sides: Sides,
  longUse: boolean,
  rounds: number,
): Promise<boolean> {
  const all: Measurements[] = files.map((file) => ({
    document: named(file),
    desktop: [],
    browser: [],
    failures: [],
  }))
  for (let round = 0; round < rounds; round++)
    for (const [index, file] of files.entries())
      for (const side of round % 2 ? sides.toReversed() : sides) {
        const { document, failures, ...measured } = all[index]!
        try {
          const values = await measure(side, file, longUse)
          if (side.name === 'browser' && (values.fileMegabytes ?? 0) < 5)
            Object.assign(values, await measureDownload(side, file))
          measured[side.name].push(values)
          const load = loadavg()[0]!.toFixed(1)
          console.log(`${document} ${side.name} ${JSON.stringify(values)} load ${load}`)
        } catch (error) {
          failures.push(`${side.name}, round ${round + 1}: ${(error as Error).message}`)
          console.log(`${document} ${failures.at(-1)}`)
        }
        writeFileSync(join(results, 'speed.json'), JSON.stringify(all, null, 1))
      }
  const { text, holds } = table(all, longUse)
  console.log(`\n${text}`)
  return holds
}

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    speed: { type: 'boolean', default: false },
    'long-use': { type: 'boolean', default: false },
    only: { type: 'string' },
    rounds: { type: 'string' },
  },
})
const only = values.only as Editor | undefined
if (only && !['docs', 'sheets', 'slides'].includes(only))
  throw new Error(`--only must be docs, sheets, or slides (got ${only})`)
const rounds = values.rounds ? Number(values.rounds) : ROUNDS
if (!Number.isInteger(rounds) || rounds < 1) throw new Error(`--rounds must be a positive integer`)

const typedIn = process.env.INIT_CWD ?? process.cwd()
const checkout = process.env.GENOFFICE_DESKTOP && resolve(typedIn, process.env.GENOFFICE_DESKTOP)
if (!checkout) throw new Error('GENOFFICE_DESKTOP must name a built GenOffice; see CONTRIBUTING.md')
const files = positionals.map((file) => resolve(typedIn, file))
const selected = values.speed
  ? files.length
    ? files
    : speedSamples(only)
  : files.length
    ? files
    : everyDocument(only)
checkBuilds(checkout, selected.map(editorFor))
const sides: Sides = [desktop(checkout), browser(join(repository, 'web/dist'))]
mkdirSync(results, { recursive: true })
const holds = values.speed
  ? await measureAll(selected, sides, values['long-use'], rounds)
  : await compareAll(selected, sides)
process.exitCode = holds ? 0 : 1
