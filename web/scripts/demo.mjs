/**
 * Puts the demo into a folder of static files: a first page, the editors, and samples. The command line makes those of the Office editors.
 * Run by itself it writes ../demo/dist.
 */
import { execFileSync } from 'node:child_process'
import { constants, cpSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const web = resolve(fileURLToPath(import.meta.url), '../..')
const samples = join(web, 'demo/samples')

const SAMPLES = {
  'report.docx': [
    ['create', '--type', 'docx', '--from', 'report.md'],
    ['docs', 'apply', '--ops', 'report.ops.json'],
  ],
  'budget.xlsx': [
    ['create', '--type', 'xlsx', '--header', '--from', 'budget.json'],
    ['sheet', 'apply', '--ops', 'budget.ops.json'],
  ],
  'plan.pptx': [['create', '--type', 'pptx', '--spec', 'plan.json']],
}

export async function makeDemo(out) {
  rmSync(out, { recursive: true, force: true })
  mkdirSync(join(out, 'samples'), { recursive: true })
  const copy = (from, to) =>
    cpSync(join(web, from), join(out, to), { recursive: true, mode: constants.COPYFILE_FICLONE })
  copy('demo/index.html', 'index.html')
  copy('demo/pictures', 'pictures')
  copy('apps/brand', 'brand')
  copy('dist', 'office')
  for (const [name, [create, apply]] of Object.entries(SAMPLES)) {
    const file = join(out, 'samples', name)
    const run = (...args) =>
      execFileSync(process.execPath, [join(web, 'cli/dist/clara-office.cjs'), ...args], {
        cwd: samples,
        env: { ...process.env, CLARA_OFFICE_AUDIT_LOG: 'off' },
      })
    run(...create, '--out', file)
    if (apply) run(...apply.toSpliced(2, 0, file))
  }
  const { samplePdf } = await import('./sample-pdf.mjs')
  writeFileSync(join(out, 'samples/guide.pdf'), await samplePdf())
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await makeDemo(join(web, 'demo/dist'))
