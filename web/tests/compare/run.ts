import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { loadavg } from 'node:os'
import { join, relative, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { compareDocument, type Report } from './document.ts'
import { judge, type Judged } from './known.ts'
import { browser, checkBuilds, desktop, repository, type Side } from './sides.ts'
import { measure, measureDownload } from './speed.ts'
import { table, type Measurements } from './table.ts'

const AT_ONCE = 2
const ROUNDS = 3

type Sides = [desktop: Side, browser: Side]
const results = join(repository, 'web/test-results/compare')
const samples = ['reviewed', 'long-text', 'long'].map((name) =>
  join(repository, `web/tests/samples/${name}.docx`),
)
const named = (file: string) => relative(repository, file)

const everyDocument = () =>
  execFileSync('git', ['ls-files', '-z', '*.docx'], { cwd: repository, encoding: 'utf8' })
    .split('\0')
    .filter(Boolean)
    .map((file) => join(repository, file))

function factsOf({ shows, pages, lines, ...report }: Report): string[] {
  if (shows.every((what) => what !== 'the document'))
    return [`no page to compare, both show a dialog: ${shows[1]}`]
  const share = Math.max(...report.shareOfDifferentPixels) * 100
  const changed = report.partsChangedBySaving.map((parts) => parts.join(', ') || 'nothing')
  return [
    `desktop and browser: ${pages.join(' and ')} pages, ${lines.join(' and ')} lines, ` +
      `at most ${share.toFixed(4)}% of a page's pixels differ`,
    `saving changed ${changed.join(' and ')}`,
  ]
}

async function compareAll(files: string[], sides: Sides): Promise<boolean> {
  const all = new Map<string, Judged>()
  const waiting = [...files]
  const work = async () => {
    for (let file = waiting.shift(); file; file = waiting.shift()) {
      const name = named(file)
      const folder = join(results, name.replaceAll('/', '--'))
      const report = await compareDocument(file, sides, folder).catch((error: Error) => error)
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
  }
  await Promise.all(Array.from({ length: AT_ONCE }, work))
  writeFileSync(join(results, 'differences.json'), JSON.stringify(Object.fromEntries(all), null, 1))
  const count = (which: keyof Judged) =>
    [...all.values()].filter((judged) => judged[which].length).length
  console.log(
    `\n${all.size} documents, ${count('explained')} with a known difference, ` +
      `${count('problems')} with another\nPictures and saved files: ${named(results)}`,
  )
  return !count('problems')
}

async function measureAll(files: string[], sides: Sides, longUse: boolean): Promise<boolean> {
  const all: Measurements[] = files.map((file) => ({
    document: named(file),
    desktop: [],
    browser: [],
    failures: [],
  }))
  for (let round = 0; round < ROUNDS; round++)
    for (const [index, file] of files.entries())
      for (const side of round % 2 ? sides.toReversed() : sides) {
        const { document, failures, ...measured } = all[index]!
        try {
          const values = await measure(side, file, longUse)
          if (side.name === 'browser') Object.assign(values, await measureDownload(side, file))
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
  },
})
const typedIn = process.env.INIT_CWD ?? process.cwd()
const checkout = process.env.GENOFFICE_DESKTOP && resolve(typedIn, process.env.GENOFFICE_DESKTOP)
if (!checkout) throw new Error('GENOFFICE_DESKTOP must name a built GenOffice; see CONTRIBUTING.md')
checkBuilds(checkout)
const sides: Sides = [desktop(checkout), browser(join(repository, 'web/dist'))]
const files = positionals.map((file) => resolve(typedIn, file))
mkdirSync(results, { recursive: true })
const holds = values.speed
  ? await measureAll(files.length ? files : samples, sides, values['long-use'])
  : await compareAll(files.length ? files : everyDocument(), sides)
process.exitCode = holds ? 0 : 1
