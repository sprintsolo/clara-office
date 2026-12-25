import { spawn } from 'node:child_process'
import { once } from 'node:events'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, sep } from 'node:path'
import { text } from 'node:stream/consumers'
import { fileURLToPath } from 'node:url'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest'
import { ON_WINDOWS, placesOf, putPackage } from './cli-package'

const TOOLS = [
  'convert',
  'create_docx',
  'create_pptx',
  'create_xlsx',
  'deck_build',
  'deck_page',
  'deck_replace',
  'deck_start',
  'docs_apply',
  'docs_check',
  'docs_read',
  'guide',
  'info',
  'merge',
  'pdf_read',
  'sheet_apply',
  'sheet_check',
  'sheet_read',
  'slides_apply',
  'slides_audit',
  'slides_check',
  'slides_read',
  'slides_replace',
]
const COMMANDS = ['info', 'create', 'convert', 'docs', 'sheet', 'slides', 'merge', 'pdf', 'guide']

const root = realpathSync(mkdtempSync(join(tmpdir(), 'clara-office-mcp-test-')))
const bundle = join(root, 'package')
const home = join(root, 'home')
const temporary = join(root, 'tmp')
const work = join(root, 'work')
const at = (name: string) => join(work, name)

type Arguments = Record<string, unknown>
interface Answer {
  status: string
  message: string
  summary: string
  suggestion?: string
  detail: Record<string, unknown>
}

function sampleAs(sample: string, name: string): string {
  copyFileSync(fileURLToPath(new URL(`samples/${sample}`, import.meta.url)), at(name))
  return at(name)
}

function jsonAs(name: string, value: unknown): string {
  mkdirSync(join(at(name), '..'), { recursive: true })
  writeFileSync(at(name), JSON.stringify(value))
  return at(name)
}

function pdfAs(name: string, words: string): string {
  const content = `BT /F1 24 Tf 72 700 Td (${words}) Tj ET`
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [4 0 R] /Count 1 >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 5 0 R /Resources << /Font << /F1 3 0 R >> >> >>',
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
  ]
  let body = '%PDF-1.4\n'
  const offsets = objects.map((object, index) => {
    const offset = body.length
    body += `${index + 1} 0 obj\n${object}\nendobj\n`
    return `${String(offset).padStart(10, '0')} 00000 n \n`
  })
  const table = body.length
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.join('')}`
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${table}\n%%EOF\n`
  writeFileSync(at(name), body, 'latin1')
  return at(name)
}

function contents(folder: string): Record<string, string> {
  const entries = readdirSync(folder, { recursive: true, withFileTypes: true })
  return Object.fromEntries(
    entries.map((entry) => {
      const path = join(entry.parentPath, entry.name)
      const name = path.slice(folder.length + 1).replaceAll(sep, '/')
      return entry.isDirectory() ? [`${name}/`, ''] : [name, readFileSync(path).toString('base64')]
    }),
  )
}
const disk = () => ({ work: contents(work), temporary: contents(temporary) })

function changed(before: Record<string, string>, after: Record<string, string>): string[] {
  const names = new Set([...Object.keys(before), ...Object.keys(after)])
  return [...names].filter((name) => before[name] !== after[name]).sort()
}

const said: string[] = []
const complaints: string[] = []
const called = new Set<string>()

async function connect(env: Record<string, string> = {}): Promise<Client> {
  const client = new Client({ name: 'test', version: '1' })
  client.onerror = (error) => complaints.push(String(error))
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: [join(bundle, 'clara-office.cjs'), 'mcp'],
      cwd: work,
      env: { ...placesOf(home, temporary), ...env },
    }),
  )
  return client
}

async function send(client: Client, name: string, args: Arguments) {
  const result = (await client.callTool({ name, arguments: args })) as CallToolResult
  const [first] = result.content
  const words = first?.type === 'text' ? first.text : ''
  said.push(words)
  return { failed: result.isError === true, words }
}

let client: Client

async function ok(name: string, args: Arguments, onlyChanges: string[] = []): Promise<Answer> {
  const before = disk()
  const { failed, words } = await send(client, name, args)
  called.add(name)
  expect(failed, words).toBe(false)
  const after = disk()
  expect(changed(before.work, after.work)).toEqual(onlyChanges)
  expect(after.temporary).toEqual(before.temporary)
  return name === 'guide' ? ({ summary: words } as Answer) : (JSON.parse(words) as Answer)
}

async function refused(name: string, args: Arguments, by = client): Promise<Answer> {
  const before = disk()
  const { failed, words } = await send(by, name, args)
  expect(failed, words).toBe(true)
  expect(disk()).toEqual(before)
  return JSON.parse(words) as Answer
}

const docText = async (file: string) =>
  JSON.stringify((await ok('docs_read', { file, full: true })).detail.items)
const deckText = async (file: string) =>
  JSON.stringify((await ok('slides_read', { file, full: true })).detail.pages)
const rows = async (file: string, range: string) =>
  (await ok('sheet_read', { file, range })).detail.rows

const replaceWord = (find: string, replace: string) => ({ op: 'findReplace', find, replace })
const setText = (el: string, words: string) => ({
  op: 'setText',
  target: { slide: 0, el },
  paragraphs: [{ runs: [{ text: words }] }],
})
const textBox = (words: string, row = 0) => ({
  op: 'addElement',
  target: { slide: 0 },
  kind: 'textbox',
  offset: { x: 914400, y: 914400 * (row + 1), cx: 3657600, cy: 640080 },
  paragraphs: [{ runs: [{ text: words }] }],
})
const STYLE = {
  colors: { background: '#FFFFFF', text: '#111111' },
  fonts: { body: 'Arial' },
  text: { title: { sizePt: 24 } },
}
const ENTRIES = [
  { title: 'Orders doubled', type: 'cover', layout: 'cover_minimal' },
  { title: 'What comes next', type: 'closing', layout: 'closing_cta' },
]
const OUTLINE = {
  core_hook: 'Orders doubled in one year',
  pages: ENTRIES.map((entry) => ({
    ...entry,
    brief: 'The title in large type and the figure of 2,400 orders under it.',
    image_queries: ['container port cranes at dawn'],
  })),
}
const page = (words: string, echo: Arguments = {}) => ({
  background: '#FFFFFF',
  ...echo,
  elements: [
    {
      type: 'text',
      x: 80,
      y: 80,
      w: 1000,
      h: 90,
      paragraphs: [{ runs: [{ text: words, sizePt: 24, color: '#111111', font: 'Arial' }] }],
    },
  ],
})

beforeAll(async () => {
  for (const folder of [home, temporary, work]) mkdirSync(folder)
  await putPackage(bundle)
}, 120_000)
beforeAll(async () => {
  client = await connect()
})
afterAll(async () => {
  await client.close()
  rmSync(root, { recursive: true })
})

test('offers exactly these tools', async () => {
  const { tools } = await client.listTools()
  expect(tools.map(({ name }) => name).sort()).toEqual(TOOLS)
  for (const { name, annotations } of tools)
    expect(annotations, name).toMatchObject({ openWorldHint: false })
})

describe('Word', () => {
  test('creates, changes and reads a file', async () => {
    const markdown = '# Report\n\nThe first draft.\n'
    await ok('create_docx', { markdown, out: at('new.docx') }, ['new.docx'])
    const ops = [replaceWord('draft', 'version')]
    await ok('docs_apply', { file: at('new.docx'), ops }, ['new.docx'])
    expect(await docText(at('new.docx'))).toContain('The first version.')
  })

  test('takes a relative path from the folder it was started in', async () => {
    sampleAs('report.docx', 'relative.docx')
    const ops = [replaceWord('상반기', 'first half')]
    await ok('docs_apply', { file: 'relative.docx', ops }, ['relative.docx'])
    expect(await docText(at('relative.docx'))).toContain('first half')
  })

  test('says where to look next in the words of these tools', async () => {
    const file = sampleAs('report.docx', 'answers.docx')
    const insert = { op: 'insert_content', afterBlockIndex: 1, html: '<p>Added</p>' }
    const { detail } = await ok('docs_apply', { file, ops: [insert] }, ['answers.docx'])
    expect(JSON.stringify(detail)).toContain('docs read lists the current ones')
    const unknown = { op: 'delete_comment', id: '99' }
    const { message } = await refused('docs_apply', { file, ops: [unknown] })
    expect(message).toContain('docs read with comments')
  })

  test('checks a file', async () => {
    const { detail } = await ok('docs_check', { file: sampleAs('report.docx', 'checked.docx') })
    expect(detail.issues).toEqual([])
    expect(detail.checks).toContain('broken_ref')
  })
})

describe('Excel', () => {
  test('creates, changes and reads a workbook', async () => {
    const data = [
      ['a', 1],
      ['sum', '=B1*2'],
    ]
    await ok('create_xlsx', { data, out: at('new.xlsx') }, ['new.xlsx'])
    const cells = [{ cell: 'B1', value: 21 }]
    await ok('sheet_apply', { file: at('new.xlsx'), cells }, ['new.xlsx'])
    expect(await rows(at('new.xlsx'), 'A1:B2')).toEqual([
      ['a', 21],
      ['sum', 42],
    ])
  })

  test('checks a workbook', async () => {
    const { detail } = await ok('sheet_check', { file: sampleAs('sales.xlsx', 'checked.xlsx') })
    expect(detail.checks).toContain('formula_error')
  })
})

describe('PowerPoint', () => {
  test('creates, changes and reads a presentation', async () => {
    const args = { ops: [textBox('Hello')], out: at('new.pptx'), audit: true }
    const created = await ok('create_pptx', args, ['new.pptx'])
    expect(created.detail.audit).toMatchObject({ counts: { error: 0 } })
    const file = sampleAs('plan.pptx', 'changed.pptx')
    await ok('slides_apply', { file, ops: [setText('e_2', 'Changed')] }, ['changed.pptx'])
    expect(await deckText(file)).toContain('Changed')
  })

  test('audits a presentation', async () => {
    const { detail } = await ok('slides_audit', { file: sampleAs('plan.pptx', 'audited.pptx') })
    expect(detail.issues).toMatchObject([{ code: 'overlap', slide: 1 }])
  })

  test('checks a page spec and rebuilds one slide from it', async () => {
    const deck = sampleAs('plan.pptx', 'rebuilt.pptx')
    const spec = jsonAs('specs/01.json', page('Rebuilt'))
    expect((await ok('slides_check', { file: spec })).summary).toContain('page builds clean')
    await ok('slides_replace', { file: deck, slide: 1, spec }, ['rebuilt.pptx'])
    const { detail } = await ok('slides_read', { file: deck })
    const [first, second, third] = detail.pages as unknown[]
    expect(JSON.stringify(first)).toContain('사업 계획')
    expect(JSON.stringify(second)).toContain('Rebuilt')
    expect(JSON.stringify(third)).toContain('분기 목표')
  })

  const dir = at('deck')

  test('starts a deck from a style and an outline', async () => {
    const { detail } = await ok('deck_start', { dir, style: STYLE, outline: OUTLINE }, [
      'deck/',
      'deck/outline.json',
      'deck/pages/',
      'deck/style.json',
    ])
    expect(detail.pages).toHaveLength(2)
    expect(detail).not.toHaveProperty('capabilities')
  })

  test('refuses to build a deck before its pages', async () => {
    const { message } = await refused('deck_build', { dir })
    expect(message).toContain('have no file yet')
  })

  test('writes the pages of a deck in order, builds it and replaces one page', async () => {
    const [cover, closing] = ENTRIES
    const state = 'deck/.deck-state.json'
    const first = { dir, index: 0, page: page('Orders doubled', cover) }
    await ok('deck_page', first, [state, 'deck/pages/01.json'])
    const second = { dir, index: 1, page: page('What comes next', closing) }
    await ok('deck_page', second, [state, 'deck/pages/02.json'])
    await ok('deck_build', { dir }, ['deck/deck.pptx'])
    expect(await deckText(join(dir, 'deck.pptx'))).toContain('What comes next')

    const again = { dir, index: 1, page: page('What comes next: Asia', closing) }
    await ok('deck_replace', again, [state, 'deck/deck.pptx', 'deck/pages/02.json'])
    const built = await deckText(join(dir, 'deck.pptx'))
    expect(built).toContain('Orders doubled')
    expect(built).toContain('What comes next: Asia')
  })
})

test('describes a file', async () => {
  const { detail } = await ok('info', { file: sampleAs('plan.pptx', 'info.pptx') })
  expect(detail).toMatchObject({ format: 'pptx', slides: 3 })
})

test('converts a file next to it', async () => {
  await ok('convert', { file: sampleAs('sales.xlsx', 'sales.xlsx'), to: 'csv' }, ['sales.csv'])
  expect(readFileSync(at('sales.csv'), 'utf8')).toContain('1월,동부,"4,510,000"')
})

test('fills a template and leaves the template alone', async () => {
  await ok('create_docx', { markdown: 'Dear {{name}},', out: at('letter.docx') }, ['letter.docx'])
  const args = { file: at('letter.docx'), data: { name: 'Ada' }, out: at('ada.docx') }
  await ok('merge', args, ['ada.docx'])
  expect(await docText(at('ada.docx'))).toContain('Dear Ada,')
})

test('reads the text of a PDF', async () => {
  const { detail } = await ok('pdf_read', { file: pdfAs('one.pdf', 'Text of the page') })
  expect(detail.pages_read).toMatchObject([{ page: 1, text: 'Text of the page' }])
})

test('prints the operations an apply tool takes', async () => {
  expect((await ok('guide', { domain: 'sheets', topic: 'set_cell' })).summary).toContain('address')
})

describe('a refused change says why and leaves the disk as it was', () => {
  const FORMATS = [
    {
      apply: 'docs_apply',
      sample: 'report.docx',
      good: replaceWord('상반기', 'first half'),
      unknown: { op: 'setHeadingLevel', target: { blockIndexes: [999] }, level: 1 },
    },
    {
      apply: 'sheet_apply',
      sample: 'sales.xlsx',
      good: { op: 'set_cell', address: 'A1', value: 'month' },
      unknown: { op: 'set_cell', sheet: 'Nowhere', address: 'A1', value: 1 },
    },
    {
      apply: 'slides_apply',
      sample: 'plan.pptx',
      good: setText('e_2', 'Changed'),
      unknown: setText('e_999', 'Nobody'),
    },
  ]

  test.each(FORMATS)('$apply: one rejected operation', async ({ apply, sample, good }) => {
    const file = sampleAs(sample, `rejected-${sample}`)
    const { message, detail } = await refused(apply, { file, ops: [good, { op: 'noSuchOp' }] })
    expect(message).toContain('noSuchOp')
    expect(detail.failures).toMatchObject([{ index: 1, reason: 'unknown_op' }])
  })

  test.each(FORMATS)('$apply: a target that is not there', async ({ apply, sample, ...ops }) => {
    const file = sampleAs(sample, `target-${sample}`)
    const { message } = await refused(apply, { file, ops: [ops.good, ops.unknown] })
    expect(message).toMatch(/No matching blocks|Nowhere|e_999/)
  })

  test.each(FORMATS)('$apply: an output that exists', async ({ apply, sample, good }) => {
    const file = sampleAs(sample, `from-${sample}`)
    const out = sampleAs(sample, `exists-${sample}`)
    const { message } = await refused(apply, { file, ops: [good], out })
    expect(message).toContain('output exists')
  })

  test.each(FORMATS)('$apply: a file that is not there', async ({ apply, sample, good }) => {
    const { message } = await refused(apply, { file: at(`missing-${sample}`), ops: [good] })
    expect(message).toContain('file not found')
  })

  test('deck_start: an outline without pages', async () => {
    const deck = { dir: at('never'), style: STYLE, outline: { core_hook: 'No pages', pages: [] } }
    const { message } = await refused('deck_start', deck)
    expect(message).toContain('"pages" array is missing or empty')
  })

  test('deck_start: a new outline that fails for a deck that exists', async () => {
    const dir = at('kept')
    await send(client, 'deck_start', { dir, style: STYLE, outline: OUTLINE })
    const style = { ...STYLE, fonts: { body: 'Georgia' } }
    const outline = { core_hook: 'No pages', pages: [] }
    const { message } = await refused('deck_start', { dir, style, outline })
    expect(message).toContain('"pages" array is missing or empty')
  })

  test.each(['style.json', 'outline.json.pending', '.deck-state.json', 'pages'])(
    'deck_start: %s is a link that leads out of the deck',
    async (name) => {
      const dir = at(`linked-${name}`)
      mkdirSync(dir)
      symlinkSync(join(root, 'elsewhere'), join(dir, name))
      const before = readdirSync(root)
      const { failed, words } = await send(client, 'deck_start', {
        dir,
        style: STYLE,
        outline: OUTLINE,
      })
      expect(failed).toBe(true)
      expect(words).toContain(`${name} is a link`)
      expect(readdirSync(dir)).toEqual([name])
      expect(readdirSync(root)).toEqual(before)
      rmSync(dir, { recursive: true })
    },
  )

  test('deck_page: a deck in a folder whose link leads nowhere now', async () => {
    symlinkSync(join(root, 'not-mounted'), at('unmounted'))
    const { failed } = await send(client, 'deck_page', { dir: at('unmounted/q3'), index: 0 })
    expect(failed).toBe(true)
    expect(readlinkSync(at('unmounted'))).toBe(join(root, 'not-mounted'))
    rmSync(at('unmounted'))
  })

  test('deck_replace: a page that the built deck does not have', async () => {
    const dir = at('short')
    await send(client, 'deck_start', { dir, style: STYLE, outline: OUTLINE })
    for (const [index, entry] of ENTRIES.entries())
      await send(client, 'deck_page', { dir, index, page: page(entry.title, entry) })
    const pptx = join(dir, 'short.pptx')
    await send(client, 'create_pptx', { ops: [textBox('Only slide')], out: pptx })
    const again = { dir, index: 1, page: page('What comes next: Asia', ENTRIES[1]), pptx }
    expect((await refused('deck_replace', again)).message).toMatch(/slide|out of range/i)
  })

  test('a path outside the allowed folders', async () => {
    mkdirSync(at('allowed'))
    const confined = await connect({ CLARA_OFFICE_ALLOWED_ROOTS: at('allowed') })
    const inside = { markdown: 'Inside', out: at('allowed/inside.docx') }
    expect((await send(confined, 'create_docx', inside)).failed).toBe(false)
    for (const { apply, sample, good } of FORMATS) {
      const file = sampleAs(sample, `outside-${sample}`)
      const { message } = await refused(apply, { file, ops: [good] }, confined)
      expect(message).toContain('outside CLARA_OFFICE_ALLOWED_ROOTS')
    }
    const deck = { dir: at('outside'), style: STYLE, outline: OUTLINE }
    const { message } = await refused('deck_start', deck, confined)
    expect(message).toContain('outside CLARA_OFFICE_ALLOWED_ROOTS')
    await confined.close()
  })
})

describe('changes to one file that are sent together all survive', () => {
  const ROWS = [0, 1, 2, 3]

  async function together(name: string, calls: Arguments[], bad: Arguments) {
    const [first, ...rest] = calls
    const sent = [first!, bad, ...rest].map((args) => send(client, name, args))
    const failed = (await Promise.all(sent)).map((answer) => answer.failed)
    expect(failed).toEqual([false, true, ...rest.map(() => false)])
  }

  test('Word', async () => {
    const file = at('together.docx')
    const markdown = ROWS.map((row) => `old${row}`).join('\n\n')
    await ok('create_docx', { markdown, out: file }, ['together.docx'])
    const calls = ROWS.map((row) => ({ file, ops: [replaceWord(`old${row}`, `new${row}`)] }))
    await together('docs_apply', calls, { file, ops: [{ op: 'noSuchOp' }] })
    const read = await docText(file)
    for (const row of ROWS) expect(read).toContain(`new${row}`)
  })

  test('Excel', async () => {
    const file = at('together.xlsx')
    await ok('create_xlsx', { data: [['head']], out: file }, ['together.xlsx'])
    const calls = ROWS.map((row) => ({ file, cells: [{ cell: `A${row + 2}`, value: row }] }))
    await together('sheet_apply', calls, { file, ops: [{ op: 'noSuchOp' }] })
    expect(await rows(file, 'A1:A5')).toEqual([['head'], ...ROWS.map((row) => [row])])
  })

  test('PowerPoint', async () => {
    const file = sampleAs('plan.pptx', 'together.pptx')
    const calls = ROWS.map((row) => ({ file, ops: [textBox(`box${row}`, row)] }))
    await together('slides_apply', calls, { file, ops: [{ op: 'noSuchOp' }] })
    const read = await deckText(file)
    for (const row of ROWS) expect(read).toContain(`box${row}`)
  })
})

describe('what the client is told', () => {
  const NOT_OFFERED =
    /slides_render|render=|deck_images|capabilities|whiteboard|\bOCR\b|\bthe app\b|in-app|hidden clara-office|(?:image|photo|web) search|generated (?:image|picture)|create_pdf|read_blocks|apply_ops|get_document_context|read_comments|read_notes|insert_web_image/i
  const PICTURE_ADDRESS = /(?:image|picture|path|data: URL)[^.\n]{0,40}\bhttps?(?::|\(s\)| URL)/i

  function expectOnlyWhatExists(words: string) {
    expect(words).not.toMatch(/genoffice|genspark|uniwork/i)
    expect(words).not.toMatch(NOT_OFFERED)
    expect(words).not.toMatch(PICTURE_ADDRESS)
    for (const [name] of words.matchAll(/\b(?:create|docs|sheet|slides|deck|pdf)_[a-z]+\b/g))
      expect(TOOLS).toContain(name)
    for (const [, name] of words.matchAll(/`clara-office ([a-z]+)/g))
      expect([...COMMANDS, 'help']).toContain(name)
  }

  test('its instructions, tools and answers name only what exists', async () => {
    expectOnlyWhatExists(client.getInstructions()!)
    const { tools } = await client.listTools()
    for (const tool of tools) expectOnlyWhatExists(JSON.stringify(tool))
    const answers = said.filter((words) => !words.includes('noSuchOp'))
    expect(answers.length).toBeGreaterThan(TOOLS.length)
    for (const words of answers) expectOnlyWhatExists(words)
  })

  test('its resources name only what exists', async () => {
    const { resources } = await client.listResources()
    expect(resources.map(({ uri }) => uri)).toEqual([
      'clara-office://guide/docs',
      'clara-office://guide/sheets',
      'clara-office://guide/slides',
      'clara-office://guide/slides/design',
      'clara-office://guide/slides/spec',
    ])
    for (const resource of resources) {
      expectOnlyWhatExists(JSON.stringify(resource))
      const [content] = (await client.readResource({ uri: resource.uri })).contents
      const words = content && 'text' in content ? content.text : ''
      expect(words.length).toBeGreaterThan(1000)
      expectOnlyWhatExists(words)
    }
  })

  test.each(['deck', 'element', 'insert', 'slide', 'table', 'text', 'addPicture', 'setChart'])(
    'the guide to %s names only what exists',
    async (topic) => {
      expectOnlyWhatExists((await ok('guide', { domain: 'slides', topic })).summary)
    },
  )
})

test('every tool was called, only protocol messages came, and only the log is in the home folder', () => {
  expect([...called].sort()).toEqual(TOOLS)
  expect(complaints).toEqual([])
  expect(Object.keys(contents(home))).toEqual(['.clara-office/', '.clara-office/cli-audit.jsonl'])
})

describe('the end of the server', () => {
  const request = (id: number, method: string, params: Arguments) =>
    `${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`
  const hello = request(1, 'initialize', {
    protocolVersion: '2025-06-18',
    capabilities: {},
    clientInfo: { name: 'test', version: '1' },
  })
  const create = (id: number, out: string) =>
    request(id, 'tools/call', { name: 'create_docx', arguments: { markdown: 'Text', out } })

  const isJson = (name: string | Buffer) => String(name).endsWith('.json')

  function start() {
    const scratch = mkdtempSync(join(root, 'scratch-'))
    const child = spawn(process.execPath, [join(bundle, 'clara-office.cjs'), 'mcp'], {
      cwd: work,
      env: { PATH: process.env.PATH, ...placesOf(home, scratch) },
      stdio: 'pipe',
    })
    child.stderr.resume()
    return { child, scratch, closed: once(child, 'close') }
  }

  test('finishes and answers the calls it was sent when the input ends', async () => {
    const { child, scratch, closed } = start()
    const output = text(child.stdout)
    child.stdin.end(hello + create(2, at('last-1.docx')) + create(3, at('last-2.docx')))
    expect(await closed).toEqual([0, null])
    const lines = (await output).trimEnd().split('\n')
    const answers = lines.map((line) => JSON.parse(line) as { id: number; result: unknown })
    expect(answers.map(({ id }) => id)).toEqual([1, 2, 3])
    expect(answers[2]!.result).not.toHaveProperty('isError')
    expect(existsSync(at('last-1.docx')) && existsSync(at('last-2.docx'))).toBe(true)
    expect(readdirSync(scratch)).toEqual([])
  })

  test('finishes the call it was sent when nobody reads the answer', async () => {
    const { child, scratch, closed } = start()
    child.stdout.destroy()
    child.stdin.end(hello + create(2, at('unread.docx')))
    expect(await closed).toEqual([0, null])
    expect(existsSync(at('unread.docx'))).toBe(true)
    expect(readdirSync(scratch)).toEqual([])
  })

  test.skipIf(ON_WINDOWS)('finishes the change it is making when it is told to stop', async () => {
    const { child, scratch, closed } = start()
    const cells = Array.from({ length: 3000 }, (_, row) => [row, `=A${row + 1}*2`])
    const call = { name: 'create_xlsx', arguments: { data: cells, out: at('stopped.xlsx') } }
    child.stdin.write(hello + request(2, 'tools/call', call))
    const inlineFiles = () => readdirSync(scratch, { recursive: true }).filter(isJson)
    await vi.waitFor(() => expect(inlineFiles()).toHaveLength(1), { timeout: 30_000, interval: 5 })
    child.kill('SIGTERM')
    expect(await closed).toEqual([null, 'SIGTERM'])
    expect(readdirSync(scratch)).toEqual([])
    expect(await rows(at('stopped.xlsx'), 'A3000:B3000')).toEqual([[2999, 5998]])
  })

  test('keeps serving when nobody reads its diagnostics', async () => {
    const { child, scratch, closed } = start()
    child.stderr.destroy()
    const output = text(child.stdout)
    child.stdin.end(`${hello}not a message\n${create(2, at('quiet.docx'))}`)
    expect(await closed).toEqual([0, null])
    expect((await output).trimEnd().split('\n')).toHaveLength(2)
    expect(existsSync(at('quiet.docx'))).toBe(true)
    expect(readdirSync(scratch)).toEqual([])
  })

  test.skipIf(ON_WINDOWS).each(['SIGTERM', 'SIGINT'] as const)(
    'leaves nothing behind after %s',
    async (signal) => {
      const { child, scratch, closed } = start()
      child.stdin.write(hello)
      await once(child.stdout, 'data')
      expect(readdirSync(scratch)).toHaveLength(1)
      child.kill(signal)
      expect(await closed).toEqual([null, signal])
      expect(readdirSync(scratch)).toEqual([])
    },
  )
})
