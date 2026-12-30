import { execFile } from 'node:child_process'
import {
  cpSync,
  existsSync,
  mkdtempSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'vitest'
import { ON_WINDOWS, placesOf, putPackage } from './cli-package'

const dir = mkdtempSync(join(tmpdir(), 'clara-office-cli-'))
const bundle = join(dir, 'package')
const at = (name: string) => join(dir, name)
const sample = (name: string) => fileURLToPath(new URL(`samples/${name}`, import.meta.url))

interface Run {
  code: number
  out: string
  answer: {
    status: string
    message?: string
    detail?: Record<string, unknown>
    warnings?: { message: string }[]
  }
}
function run(args: string[], { input = '', env = {}, from = bundle } = {}): Promise<Run> {
  return new Promise((resolve) => {
    const child = execFile(
      process.execPath,
      [join(from, 'clara-office.cjs'), ...args],
      {
        cwd: dir,
        env: { PATH: process.env.PATH, ...placesOf(dir, tmpdir()), ...env },
        maxBuffer: 1 << 26,
      },
      (error, stdout, stderr) =>
        resolve({
          code: typeof error?.code === 'number' ? error.code : 0,
          out: stdout + stderr,
          answer: args.includes('--json') ? JSON.parse(stdout) : { status: '' },
        }),
    )
    child.stdin!.end(input)
  })
}
async function ok(args: string[], options?: Parameters<typeof run>[1]): Promise<Run> {
  const result = await run([...args, '--json'], options)
  expect(result.answer).toMatchObject({ status: 'ok' })
  expect(result.code).toBe(0)
  return result
}
const json = (name: string, value: unknown) => {
  writeFileSync(at(name), JSON.stringify(value))
  return at(name)
}

/** GenOffice's presentation writer adds entries for folders; they hold nothing. */
function changedParts(before: string, after: string): string[] {
  const [a, b] = [before, after].map((path) => unzipSync(readFileSync(path)))
  return [...new Set([...Object.keys(a!), ...Object.keys(b!)])]
    .filter((name) => !name.endsWith('/'))
    .filter((name) => !a![name] || !b![name] || !Buffer.from(a![name]).equals(b![name]))
    .sort()
}

beforeAll(() => putPackage(bundle))
afterAll(() => rmSync(dir, { recursive: true }))

test('creates a Word file', async () => {
  writeFileSync(
    at('a.md'),
    '# Report\n\nFirst **draft** of the text.\n\n| a | b |\n|---|---|\n| 1 | 2 |\n',
  )
  await ok(['create', '--type', 'docx', '--from', at('a.md'), '--out', at('a.docx')])
})

test('changes one word of a Word file', async () => {
  const op = { op: 'findReplace', find: 'draft', replace: 'version' }
  await ok(['docs', 'apply', at('a.docx'), '--ops', json('a.json', [op]), '--out', at('b.docx')])
  expect(changedParts(at('a.docx'), at('b.docx'))).toEqual([
    'docProps/core.xml',
    'word/document.xml',
  ])
})

test.each(['accept_changes', 'reject_changes'])(
  'edits a Word file further after %s in the same list',
  async (settle) => {
    const replace = (find: string, text: string) => ({ op: 'findReplace', find, replace: text })
    const list = [replace('계약서', '약정서'), { op: settle, all: true }, replace('약정서', '계약')]
    const out = at(`${settle}.docx`)
    await ok([
      'docs',
      'apply',
      sample('reviewed.docx'),
      '--ops',
      json('s.json', list),
      '--out',
      out,
    ])
    const { out: text } = await ok(['docs', 'read', out])
    expect(text).toContain('창고 이용 계약')
    expect(text).not.toMatch(/계약서|약정서/)
  },
)

test('reads and checks a Word file', async () => {
  expect((await ok(['docs', 'read', at('b.docx')])).out).toContain('First version of the text.')
  expect((await ok(['docs', 'check', at('b.docx')])).answer.detail).toBeDefined()
})

test('creates a workbook', async () => {
  const table = json('t.json', [
    ['a', 1],
    ['b', 2],
    ['sum', '=SUM(B1:B2)'],
  ])
  await ok(['create', '--type', 'xlsx', '--from', table, '--out', at('t.xlsx')])
})

test('changes one cell of a workbook', async () => {
  const cells = json('cells.json', [{ cell: 'B1', value: 5 }])
  await ok(['sheet', 'apply', at('t.xlsx'), '--cells', cells, '--out', at('u.xlsx')])
  expect(changedParts(at('t.xlsx'), at('u.xlsx'))).toEqual(['xl/worksheets/sheet1.xml'])
})

test('reads a workbook with its recalculated results and checks it', async () => {
  const read = await ok(['sheet', 'read', at('u.xlsx')])
  expect(read.answer.detail!.rows).toEqual([
    ['a', 5],
    ['b', 2],
    ['sum', 7],
  ])
  await ok(['sheet', 'check', at('u.xlsx')])
})

test('one cell of an existing workbook changes its sheet and the results that use it', async () => {
  const cells = json('one.json', [{ cell: 'C2', value: 1 }])
  await ok(['sheet', 'apply', sample('sales.xlsx'), '--cells', cells, '--out', at('sales.xlsx')])
  const [cell, results] = ['xl/worksheets/sheet1.xml', 'xl/worksheets/sheet2.xml']
  expect(changedParts(sample('sales.xlsx'), at('sales.xlsx'))).toEqual([cell, results])
  const withoutResults = (path: string) =>
    strFromU8(unzipSync(readFileSync(path))[results]!).replace(/<v>[^<]*<\/v>/g, '<v></v>')
  expect(withoutResults(at('sales.xlsx'))).toBe(withoutResults(sample('sales.xlsx')))
})

test('changes the text of one box of a presentation', async () => {
  const op = {
    op: 'setText',
    target: { slide: 0, el: 'e_2' },
    paragraphs: [{ runs: [{ text: 'Changed' }] }],
  }
  const ops = json('s.json', [op])
  await ok(['slides', 'apply', sample('plan.pptx'), '--ops', ops, '--out', at('plan.pptx')])
  expect(changedParts(sample('plan.pptx'), at('plan.pptx'))).toEqual(['ppt/slides/slide1.xml'])
})

test('reads and checks a presentation', async () => {
  expect((await ok(['slides', 'read', at('plan.pptx')])).out).toContain('Changed')
  await ok(['slides', 'audit', at('plan.pptx')])
})

test('creates a presentation', async () => {
  const page = {
    background: '#FFFFFF',
    elements: [
      {
        type: 'text',
        x: 80,
        y: 80,
        w: 600,
        h: 80,
        paragraphs: [{ runs: [{ text: 'Hi', sizePt: 24 }] }],
      },
    ],
  }
  await ok(['create', '--type', 'pptx', '--spec', json('p.json', page), '--out', at('new.pptx')])
  expect((await ok(['slides', 'read', at('new.pptx')])).out).toContain('Hi')
})

test('reads and exports a sheet of many rows and leaves nothing behind', async () => {
  const rows = Array.from({ length: 5000 }, (_, row) => [`row ${row + 1}`, row + 1])
  const temporary = mkdtempSync(at('tmp-'))
  const env = placesOf(dir, temporary)
  const table = json('many.json', rows)
  await ok(['create', '--type', 'xlsx', '--from', table, '--out', at('many.xlsx')], { env })
  const read = await ok(['sheet', 'read', at('many.xlsx'), '--range', 'A4999:B5000'], { env })
  expect(read.answer.detail!.rows).toEqual(rows.slice(-2))
  await ok(['convert', at('many.xlsx'), '--to', 'csv'], { env })
  expect(readFileSync(at('many.csv'), 'utf8').trim().split(/\r?\n/)).toHaveLength(5000)
  expect(readdirSync(temporary)).toEqual([])
})

/** Its cells have a font that is not there: IronCalc panics on it. */
function workbookThatStopsTheEngine(): string {
  const parts = unzipSync(readFileSync(sample('sales.xlsx')))
  parts['xl/styles.xml'] = strToU8(
    '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
      '<fonts count="1"><font/></fonts><cellStyleXfs count="1"><xf/></cellStyleXfs>' +
      '<cellXfs count="5"><xf fontId="1"/><xf fontId="1"/><xf fontId="1"/><xf fontId="1"/><xf fontId="1"/></cellXfs></styleSheet>',
  )
  writeFileSync(at('odd.xlsx'), zipSync(parts))
  return at('odd.xlsx')
}

test('reports an engine that stops, and keeps the file', async () => {
  const odd = workbookThatStopsTheEngine()
  const before = readFileSync(odd)
  const recalc = await run(['sheet', 'recalc', odd, '--json'])
  expect(recalc.code).toBe(3)
  expect(recalc.answer.message).toContain('The workbook engine stopped')
  expect(readFileSync(odd).equals(before)).toBe(true)

  const cells = json('odd.json', [{ cell: 'C2', value: 1 }])
  const apply = await ok(['sheet', 'apply', odd, '--cells', cells, '--out', at('odd2.xlsx')])
  expect(apply.answer.warnings![0]!.message).toContain('The workbook engine stopped')
})

test('reports an engine that does not start', async () => {
  const broken = at('broken')
  cpSync(bundle, broken, { recursive: true })
  writeFileSync(join(broken, 'xlsx-engine.wasm'), 'not WebAssembly')
  const read = await run(['sheet', 'read', sample('sales.xlsx'), '--json'], { from: broken })
  expect(read.code).toBe(3)
  expect(read.answer.message).toContain('The workbook engine did not start: CompileError')
})

const COMMANDS = [
  'info',
  'create',
  'convert',
  'docs',
  'sheet',
  'slides',
  'merge',
  'pdf',
  'guide',
  'mcp',
  'connect',
]
const VERBS: Record<string, string[]> = {
  docs: ['read', 'apply', 'check', 'compare'],
  sheet: ['read', 'apply', 'links', 'check', 'recalc'],
  slides: ['read', 'apply', 'audit', 'check', 'replace'],
}
const SLIDE_TOPICS = ['design', 'spec', 'deck', 'element', 'insert', 'slide', 'table', 'text']
const DESKTOP_TOOLS =
  /insert_web_image|generate_deck|regenerate_slide|set_slide_background|replace_image|read_slide|execute_slide_script|web_search/

test('offers exactly these commands', async () => {
  const { out } = await run(['help'])
  expect([...out.matchAll(/^ {2}([a-z]+) {2}/gm)].map((found) => found[1])).toEqual(COMMANDS)
})

test.each([
  ['help'],
  ...COMMANDS.map((name) => ['help', name]),
  ...['docs', 'sheets', 'slides'].map((kind) => ['guide', kind]),
  ...SLIDE_TOPICS.map((topic) => ['guide', 'slides', topic]),
])('says our name and names only commands that exist: %s %s %s', async (...args) => {
  const { code, out } = await run(args.filter(Boolean))
  expect(code).toBe(0)
  expect(out).not.toMatch(/genoffice|genspark|uniwork/i)
  expect(out).not.toMatch(DESKTOP_TOOLS)
  for (const [, name, verb] of out.matchAll(/`clara-office ([a-z]+) ?([a-z]*)/g)) {
    expect([...COMMANDS, 'help']).toContain(name)
    if (verb && VERBS[name!]) expect(VERBS[name!]).toContain(verb)
  }
})

test.each([
  ['mcp', 'install', 'claude'],
  ['mcp', '--http', '8080'],
  ['open', 'a.docx'],
  ['slides', 'render', 'a.pptx'],
  ['slides', 'images', 'outline.json'],
  ['create', '--type', 'pdf', '--from', 'a.md', '--out', 'a.pdf'],
  ['convert', 'a.docx', '--to', 'pdf'],
  ['convert', 'a.hwp', '--to', 'docx'],
  ['convert', 'without-extension', '--to', 'docx'],
  ['info', 'a.whiteboard'],
  ['info', 'a.board'],
  ['create', '--type', 'pptx', '--spec', 'p.json', '--out', 'x.pptx', '--render'],
])('refuses what needs the desktop application or the web: %s %s %s', async (...args) => {
  const { code, answer } = await run([...args.filter(Boolean), '--json'])
  expect(code).toBe(1)
  expect(answer.message).not.toMatch(/genoffice/i)
})

describe('a picture on the web is not downloaded', () => {
  const url = 'https://example.com/a.png'
  const env = { NODE_OPTIONS: `--require ${at('watch.cjs')}` }
  beforeAll(() =>
    writeFileSync(
      at('watch.cjs'),
      `const fs = require('node:fs')
       const note = (what) => () => { fs.appendFileSync(${JSON.stringify(at('network.log'))}, what); throw new Error(what) }
       require('node:net').Socket.prototype.connect = note('connect')
       require('node:dns').lookup = note('lookup')
       globalThis.fetch = note('fetch')`,
    ),
  )
  afterEach(() => expect(existsSync(at('network.log'))).toBe(false))

  test('in a Markdown file', async () => {
    writeFileSync(at('web.md'), `# Web\n\n![a](${url})\n`)
    await ok(['create', '--type', 'docx', '--from', at('web.md'), '--out', at('web.docx')], { env })
  })

  test('in a change to a Word file', async () => {
    const ops = json('picture.json', [{ op: 'insert_image', url }])
    const file = ['docs', 'apply', at('web.docx'), '--ops', ops, '--out', at('i.docx')]
    const { code, out } = await run([...file, '--json'], { env })
    expect(code).toBe(1)
    expect(out).toContain('a web address is not downloaded')
    expect(existsSync(at('i.docx'))).toBe(false)
  })

  test('in a change to a workbook', async () => {
    const ops = json('image.json', [{ op: 'add_image', path: url, anchorCell: 'A1' }])
    const file = ['sheet', 'apply', sample('sales.xlsx'), '--ops', ops, '--out', at('i.xlsx')]
    const { code, answer } = await run([...file, '--json'], { env })
    expect(code).toBe(1)
    expect(answer.message).toContain('a web address is not downloaded')
    expect(existsSync(at('i.xlsx'))).toBe(false)
  })
})

test('takes nothing from the folder it is installed in', async () => {
  for (const name of ['canvas', 'jsdom', 'mermaid']) {
    mkdirSync(at(`node_modules/${name}`), { recursive: true })
    writeFileSync(at(`node_modules/${name}/index.js`), 'process.exit(9)')
  }
  await ok(['docs', 'read', at('a.docx')])
})

test.skipIf(ON_WINDOWS)('runs through a link, as npm installs it', async () => {
  symlinkSync(join(bundle, 'clara-office.cjs'), at('clara-office'))
  const expected = JSON.parse(
    readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
  ).version
  const version = await new Promise((resolve) =>
    execFile(at('clara-office'), ['--version'], (_, stdout) => resolve(stdout)),
  )
  expect(version).toBe(`clara-office ${expected}\n`)
})
