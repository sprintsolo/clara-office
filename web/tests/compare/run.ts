import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { loadavg } from 'node:os'
import { join, relative, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { compareDocument } from './document.ts'
import type { Difference } from './differences.ts'
import { browser, desktop, repository, type Side } from './sides.ts'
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
  const found = new Map<string, Difference[]>()
  const waiting = [...files]
  const work = async () => {
    for (let file = waiting.shift(); file; file = waiting.shift()) {
      const name = named(file)
      const folder = join(results, name.replaceAll('/', '--'))
      const report = await compareDocument(file, sides, folder).catch((error: Error) => error)
      if (report instanceof Error) {
        found.set(name, [{ kind: 'opening', what: `not compared: ${report.message}` }])
        console.log(`\n${name}\n  not compared: ${report.message}`)
        continue
      }
      found.set(name, report.differences)
      const { shows, pages, lines, changed, differences } = report
      console.log(`\n${name}`)
      if (pages[1])
        console.log(
          `  desktop and browser: ${pages.join(' and ')} pages, ${lines.join(' and ')} lines\n` +
            `  saving changed ${changed.map((parts) => parts.join(', ') || 'nothing').join(' and ')}`,
        )
      else console.log(`  shows ${shows[1]}`)
      for (const { kind, what } of differences) console.log(`  ${kind}: ${what}`)
      if (!differences.length) console.log('  no difference')
    }
  }
  await Promise.all(Array.from({ length: workers }, work))
  writeFileSync(
    join(results, 'differences.json'),
    JSON.stringify(Object.fromEntries(found), null, 1),
  )
  const different = [...found.values()].filter((differences) => differences.length)
  console.log(`\n${files.length} documents, ${different.length} with a difference`)
  console.log(`Pictures and saved files: ${named(results)}`)
  return !different.length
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
