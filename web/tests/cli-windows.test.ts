import { execFile } from 'node:child_process'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest'
import { putPackage } from './cli-package'

const disk = realpathSync(mkdtempSync(join(tmpdir(), 'clara-office-windows-')))
const PACKAGE = 'C/Program Files/clara-office'
const HOME = String.raw`C:\Users\홍 길동`
const DOCUMENTS = String.raw`C:\Users\홍 길동\문서 함`
const SHARE = String.raw`\\server\공유 폴더\2026년`
const imitation = fileURLToPath(new URL('as-on-windows.cjs', import.meta.url))

const onDisk = (path: string) =>
  join(disk, ...path.replace(/^\\\\/, '').replace(':', '').split('\\'))
function put(path: string, content: string | Uint8Array): string {
  mkdirSync(join(onDisk(path), '..'), { recursive: true })
  writeFileSync(onDisk(path), content)
  return path
}
const putJson = (path: string, value: unknown) => put(path, JSON.stringify(value))
function putSample(name: string, path: string): string {
  mkdirSync(join(onDisk(path), '..'), { recursive: true })
  copyFileSync(fileURLToPath(new URL(`samples/${name}`, import.meta.url)), onDisk(path))
  return path
}
const files = () =>
  readdirSync(disk, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name).slice(disk.length + 1))
    .filter((path) => !path.startsWith(PACKAGE) && !path.includes('.clara-office'))
    .sort()

interface Answer {
  status: string
  message?: string
  output_path?: string
  detail: Record<string, unknown>
}
const COMMAND = ['--require', imitation, join(disk, PACKAGE, 'clara-office.cjs')]
const environment = (cwd: string) => ({
  PATH: process.env.PATH!,
  NODE_OPTIONS: `--require ${JSON.stringify(imitation)}`,
  WINDOWS_DISK: disk,
  WINDOWS_CWD: cwd,
  USERPROFILE: HOME,
  TEMP: String.raw`C:\Users\홍 길동\AppData\Local\Temp`,
})
function run(args: string[], { cwd = DOCUMENTS, env = {} } = {}): Promise<Answer> {
  return new Promise((resolve, reject) =>
    execFile(
      process.execPath,
      [...COMMAND, ...args, '--json'],
      { env: { ...environment(cwd), ...env }, maxBuffer: 1 << 26 },
      (_, stdout, stderr) => {
        try {
          resolve(JSON.parse(stdout) as Answer)
        } catch {
          reject(new Error(stdout + stderr))
        }
      },
    ),
  )
}
async function ok(...call: Parameters<typeof run>): Promise<Answer> {
  const answer = await run(...call)
  expect(answer.status, answer.message).toBe('ok')
  return answer
}

beforeAll(() => putPackage(join(disk, PACKAGE)))
beforeEach(() => {
  for (const name of ['C/Users', 'C/Data', 'D', 'server'])
    rmSync(join(disk, name), { recursive: true, force: true })
})
afterAll(() => rmSync(disk, { recursive: true }))

describe.each([DOCUMENTS, SHARE])('in %s', (folder) => {
  const at = (name: string) => `${folder}\\${name}`
  const place = onDisk(folder).slice(disk.length + 1)

  test('creates, changes and reads a workbook', async () => {
    const table = putJson(at('표.json'), [
      ['값', 1],
      ['두 배', '=B1*2'],
    ])
    await ok(['create', '--type', 'xlsx', '--from', table, '--out', at('매출 표.xlsx')])
    const cells = putJson(at('cells.json'), [{ cell: 'B1', value: 21 }])
    await ok(['sheet', 'apply', at('매출 표.xlsx'), '--cells', cells])
    const { detail } = await ok(['sheet', 'read', at('매출 표.xlsx')])
    expect(detail.rows).toEqual([
      ['값', 21],
      ['두 배', 42],
    ])
    expect(files()).toEqual(['cells.json', '매출 표.xlsx', '표.json'].map((n) => `${place}/${n}`))
  })

  test('creates, changes and reads a Word file', async () => {
    const draft = put(at('초안.md'), '# 보고서\r\n\r\n첫 초안입니다.\r\n')
    await ok(['create', '--type', 'docx', '--from', draft, '--out', at('보고 서.docx')])
    const ops = putJson(at('ops.json'), [{ op: 'findReplace', find: '초안', replace: '판' }])
    await ok(['docs', 'apply', at('보고 서.docx'), '--ops', ops])
    const { detail } = await ok(['docs', 'read', at('보고 서.docx')])
    expect(JSON.stringify(detail)).toContain('첫 판입니다.')
    expect(files()).toEqual(['ops.json', '보고 서.docx', '초안.md'].map((n) => `${place}/${n}`))
  })

  test('changes and reads a presentation', async () => {
    const deck = putSample('plan.pptx', at('사업 계획.pptx'))
    const text = [{ runs: [{ text: '바뀐 제목' }] }]
    const op = { op: 'setText', target: { slide: 0, el: 'e_2' }, paragraphs: text }
    await ok(['slides', 'apply', deck, '--ops', putJson(at('ops.json'), [op])])
    const { detail } = await ok(['slides', 'read', deck])
    expect(JSON.stringify(detail)).toContain('바뀐 제목')
    expect(files()).toEqual(['ops.json', '사업 계획.pptx'].map((n) => `${place}/${n}`))
  })
})

test.each([
  ['relative to the folder it was started in', String.raw`하위 폴더\sales.xlsx`],
  ['with forward slashes', 'C:/Users/홍 길동/문서 함/하위 폴더/sales.xlsx'],
  ['without the drive', String.raw`\Users\홍 길동\문서 함\하위 폴더\sales.xlsx`],
])('finds a workbook by a path %s', async (_, path) => {
  const file = putSample('sales.xlsx', String.raw`${DOCUMENTS}\하위 폴더\sales.xlsx`)
  await ok([
    'sheet',
    'apply',
    path,
    '--cells',
    putJson(`${DOCUMENTS}\\c.json`, [{ cell: 'A1', value: '달' }]),
  ])
  expect((await ok(['sheet', 'read', file, '--range', 'A1:A1'])).detail.rows).toEqual([['달']])
  expect(files()).toHaveLength(2)
})

const XML_WORKBOOK = `<?xml version="1.0"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
<Worksheet ss:Name="Sheet1"><Table><Row><Cell><Data ss:Type="Number">21</Data></Cell></Row></Table></Worksheet></Workbook>`

test.each([DOCUMENTS, SHARE])('converts an old workbook in %s', async (folder) => {
  const old = put(`${folder}\\예전 표.xls`, XML_WORKBOOK)
  await ok(['convert', old, '--to', 'xlsx'])
  const { detail } = await ok(['sheet', 'read', `${folder}\\예전 표.xlsx`])
  expect(detail.rows).toEqual([[21]])
  const place = onDisk(folder).slice(disk.length + 1)
  expect(files()).toEqual([`${place}/예전 표.xls`, `${place}/예전 표.xlsx`])
})

test('changes one cell and nothing else of a workbook', async () => {
  const file = putSample('sales.xlsx', `${DOCUMENTS}\\sales.xlsx`)
  const before = unzipSync(readFileSync(onDisk(file)))
  const bold = [{ op: 'format_range', range: 'C2', format: { bold: true } }]
  await ok(['sheet', 'apply', file, '--ops', putJson(`${DOCUMENTS}\\ops.json`, bold)])
  const after = unzipSync(readFileSync(onDisk(file)))
  expect(Object.keys(after).sort()).toEqual(Object.keys(before).sort())
  const changed = Object.keys(after).filter(
    (name) => !Buffer.from(after[name]!).equals(before[name]!),
  )
  expect(changed.sort()).toEqual(['xl/styles.xml', 'xl/worksheets/sheet1.xml'])
})

test('keeps to the allowed folders', async () => {
  const env = { CLARA_OFFICE_ALLOWED_ROOTS: String.raw`${DOCUMENTS};\\server\공유 폴더` }
  const draft = put(`${DOCUMENTS}\\a.md`, 'Text')
  const create = (out: string) =>
    run(['create', '--type', 'docx', '--from', draft, '--out', out], { env })
  for (const out of [`${DOCUMENTS}\\in.docx`, `${SHARE}\\in.docx`]) {
    expect(await create(out)).toMatchObject({ status: 'ok' })
    expect(existsSync(onDisk(out))).toBe(true)
  }
  const before = files()
  for (const out of [
    String.raw`..\out.docx`,
    String.raw`C:\Users\홍 길동\문서 함 2\out.docx`,
    String.raw`D:\Users\홍 길동\문서 함\out.docx`,
    String.raw`\\server\공유 폴더 2\out.docx`,
    '/out.docx',
  ])
    expect((await create(out)).message, out).toContain('outside CLARA_OFFICE_ALLOWED_ROOTS')
  expect(files()).toEqual(before)
})

test('the tools keep to the allowed folders and start a deck in one', async () => {
  const client = new Client({ name: 'test', version: '1' })
  const env = { ...environment(DOCUMENTS), CLARA_OFFICE_ALLOWED_ROOTS: '.' }
  const args = [...COMMAND, 'mcp']
  await client.connect(new StdioClientTransport({ command: process.execPath, args, env }))
  const refused = async (name: string, values: Record<string, unknown>) =>
    (await client.callTool({ name, arguments: values })).isError === true
  const style = {
    colors: { background: '#FFFFFF', text: '#111111' },
    fonts: { body: 'Arial' },
    text: { title: { sizePt: 24 } },
  }
  const brief = 'The title in large type and the figure of 2,400 orders under it.'
  const pages = [
    { title: 'Orders doubled', type: 'cover', layout: 'cover_minimal', brief },
    { title: 'What comes next', type: 'closing', layout: 'closing_cta', brief },
  ]
  const outline = { core_hook: 'Orders doubled in one year', pages }
  const outcomes = [
    await refused('create_docx', { markdown: '본문', out: `${DOCUMENTS}\\새 글.docx` }),
    await refused('create_docx', { markdown: '본문', out: `${HOME}\\밖.docx` }),
    await refused('deck_start', { dir: String.raw`발표 자료\1분기`, style, outline }),
    await refused('deck_start', { dir: String.raw`D:\발표 자료`, style, outline }),
  ]
  await client.close()
  expect(outcomes).toEqual([false, true, false, true])
  const place = onDisk(DOCUMENTS).slice(disk.length + 1)
  expect(files()).toEqual(
    ['발표 자료/1분기/outline.json', '발표 자료/1분기/style.json', '새 글.docx'].map(
      (name) => `${place}/${name}`,
    ),
  )
})

function workbookLinkedTo(target: string): Uint8Array {
  const sample = fileURLToPath(new URL('samples/sales.xlsx', import.meta.url))
  const parts = unzipSync(readFileSync(sample))
  const change = (name: string, from: string | RegExp, to: string) => {
    const text = strFromU8(parts[name]!)
    expect(text).toMatch(from)
    parts[name] = strToU8(text.replace(from, () => to))
  }
  const relationships = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
  const one = (type: string, to: string, more = '') =>
    `<Relationship Id="link" Type="${relationships}/${type}" Target="${to}"${more}/>`
  change(
    'xl/workbook.xml',
    '</sheets>',
    `</sheets><externalReferences><externalReference xmlns:r="${relationships}" r:id="link"/></externalReferences>`,
  )
  change(
    'xl/workbook.xml',
    '</definedNames>',
    '<definedName name="세배">매출!$B$90</definedName></definedNames>',
  )
  change(
    'xl/_rels/workbook.xml.rels',
    '</Relationships>',
    `${one('externalLink', 'externalLinks/externalLink1.xml')}</Relationships>`,
  )
  change(
    '[Content_Types].xml',
    '</Types>',
    '<Override PartName="/xl/externalLinks/externalLink1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.externalLink+xml"/></Types>',
  )
  change(
    'xl/worksheets/sheet1.xml',
    '</sheetData>',
    '<row r="90"><c r="A90"><f>[1]Sheet1!A1*2</f><v>1</v></c><c r="B90"><v>3</v></c></row><row r="91"><c r="A91"><f>[1]Sheet1!A1*세배</f><v>1</v></c></row></sheetData>',
  )
  parts['xl/externalLinks/externalLink1.xml'] = strToU8(
    `<externalLink xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${relationships}"><externalBook r:id="link"><sheetNames><sheetName val="Sheet1"/></sheetNames></externalBook></externalLink>`,
  )
  parts['xl/externalLinks/_rels/externalLink1.xml.rels'] = strToU8(
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${one('externalLinkPath', target, ' TargetMode="External"')}</Relationships>`,
  )
  return zipSync(parts)
}

test.each([
  [DOCUMENTS, '원본.xlsx', String.raw`${DOCUMENTS}\원본.xlsx`],
  [DOCUMENTS, '../원본.xlsx', String.raw`${HOME}\원본.xlsx`],
  [SHARE, '../원본.xlsx', String.raw`\\server\공유 폴더\원본.xlsx`],
  ['D:\\Docs', '/Data/source.xlsx', String.raw`D:\Data\source.xlsx`],
  ['D:\\Docs', '../../../Data/source.xlsx', String.raw`D:\Data\source.xlsx`],
  [SHARE, '/Data/source.xlsx', String.raw`\\server\공유 폴더\Data\source.xlsx`],
  [SHARE, '../../../Data/source.xlsx', String.raw`\\server\공유 폴더\Data\source.xlsx`],
  [DOCUMENTS, 'file:///C:/Data/source.xlsx', String.raw`C:\Data\source.xlsx`],
  [DOCUMENTS, String.raw`file:///\\server\data\source.xlsx`, String.raw`\\server\data\source.xlsx`],
  [DOCUMENTS, 'file://server/data/source.xlsx', String.raw`\\server\data\source.xlsx`],
])('a workbook in %s reads the workbook it links to as %s', async (folder, target, source) => {
  const table = putJson(String.raw`C:\Data\table.json`, {
    sheets: [{ name: 'Sheet1', rows: [[21]] }],
  })
  await ok(['create', '--type', 'xlsx', '--from', table, '--out', source])
  const book = put(`${folder}\\연결.xlsx`, workbookLinkedTo(target))
  const [link] = (await ok(['sheet', 'links', book])).detail.links as [Record<string, unknown>]
  expect(link).toMatchObject({ reachable: true })
  expect(link.source).toBe(source)
  await ok(['sheet', 'links', book, '--update'])
  const { rows } = (await ok(['sheet', 'read', book, '--range', 'A90:A91'])).detail
  expect(rows).toEqual([[42], [63]])
})
