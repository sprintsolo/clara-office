import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { loadavg } from 'node:os'
import { join, relative, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { compareDocument } from './document.ts'
import { judge, type Judged } from './known.ts'
import { browser, checkCommit, desktop, repository, type Side } from './sides.ts'
import { measure, measureOverLine, type Measured } from './speed.ts'
import { table, type Measurements } from './table.ts'

const USAGE = `npm run compare -- [file.docx ...]            pages, lines, pictures and the saved file
npm run compare -- --speed [file.docx ...]    speed and memory
Without a file: every Word document in this repository, or the three samples for --speed.
  --long-use      with --speed: also how memory grows; two minutes more for each run
  --rounds <n>    how often each side is measured (3)
  --workers <n>   how many documents are compared at once (2)`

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

async function compareAll(files: string[], sides: [Side, Side], workers: number): Promise<boolean> {
  const all = new Map<string, Judged>()
  const waiting = [...files]
  const work = async () => {
    for (let file = waiting.shift(); file; file = waiting.shift()) {
      const name = named(file)
      const folder = join(results, name.replaceAll('/', '--'))
      const report = await compareDocument(file, sides, folder).catch((error: Error) => error)
      if (report instanceof Error) {
        const problems = [`not compared: ${report.message}`]
        all.set(name, { explained: [], problems })
        console.log(`\n${name}\n  ${problems[0]}`)
        continue
      }
      const { shows, pages, lines, pictures, changed } = report
      const judged = judge(name, report.differences)
      all.set(name, judged)
      const facts = pages[1]
        ? [
            `desktop and browser: ${pages.join(' and ')} pages, ${lines.join(' and ')} lines, ` +
              `at most ${(Math.max(...pictures) * 100).toFixed(4)}% of a page's pixels differ`,
            `saving changed ${changed.map((parts) => parts.join(', ') || 'nothing').join(' and ')}`,
          ]
        : [`shows ${shows[1]}`]
      const known = judged.explained.map(
        ({ difference, reason }) => `known: ${difference} (${reason})`,
      )
      const none = known.length + judged.problems.length ? [] : ['no difference']
      console.log([`\n${name}`, ...facts, ...known, ...judged.problems, ...none].join('\n  '))
    }
  }
  await Promise.all(Array.from({ length: workers }, work))
  writeFileSync(join(results, 'differences.json'), JSON.stringify(Object.fromEntries(all), null, 1))
  const count = (which: keyof Judged) =>
    [...all.values()].filter((judged) => judged[which].length).length
  console.log(
    `\n${files.length} documents, ${count('explained')} with a known difference, ` +
      `${count('problems')} with another\nPictures and saved files: ${named(results)}`,
  )
  return !count('problems')
}

async function measureAll(
  files: string[],
  sides: [Side, Side],
  rounds: number,
  longUse: boolean,
): Promise<boolean> {
  const measured: Measurements[] = files.map((file) => ({
    document: named(file),
    desktop: [],
    browser: [],
  }))
  for (let round = 0; round < rounds; round++)
    for (const [index, file] of files.entries()) {
      for (const side of round % 2 ? sides.toReversed() : sides) {
        const values: Measured = await measure(side, file, longUse)
        if (side.name === 'browser') Object.assign(values, await measureOverLine(side, file))
        measured[index]![side.name].push(values)
        const load = loadavg()[0]!.toFixed(1)
        console.log(`${named(file)} ${side.name} ${JSON.stringify(values)} load ${load}`)
      }
    }
  writeFileSync(join(results, 'speed.json'), JSON.stringify(measured, null, 1))
  const { text, holds } = table(measured)
  console.log(`\n${text}`)
  return holds
}

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    speed: { type: 'boolean', default: false },
    'long-use': { type: 'boolean', default: false },
    rounds: { type: 'string', default: '3' },
    workers: { type: 'string', default: '2' },
    help: { type: 'boolean', default: false },
  },
})
if (values.help) {
  console.log(USAGE)
  process.exit()
}
const checkout = process.env.GENOFFICE_DESKTOP
if (!checkout) throw new Error('GENOFFICE_DESKTOP must name a built GenOffice; see CONTRIBUTING.md')
checkCommit(resolve(checkout))
const sides: [Side, Side] = [desktop(resolve(checkout)), browser(join(repository, 'web/dist'))]
const files = positionals.map((file) => resolve(process.env.INIT_CWD ?? '.', file))
mkdirSync(results, { recursive: true })
const holds = values.speed
  ? await measureAll(
      files.length ? files : samples,
      sides,
      Number(values.rounds),
      values['long-use'],
    )
  : await compareAll(files.length ? files : everyDocument(), sides, Number(values.workers))
process.exitCode = holds ? 0 : 1
