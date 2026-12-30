import { readFileSync } from 'node:fs'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { beforeAll, expect, test, vi } from 'vitest'
import { loadEngine } from '../runtime/engine'
import { type File, lookup, makeDirs } from '../runtime/fs-tree'
import { ENGINE_PATH, spawn } from '../runtime/node/child_process'
import { existsSync, placeFile, readdirSync, readFileSync as readWeb } from '../runtime/node/fs'

const file = (path: string) => readFileSync(new URL(path, import.meta.url))
const sales = file('./samples/sales.xlsx')

interface Answer {
  ok: boolean
  error?: { code: string }
  result: {
    sessionId: string
    sheets: { id: string; name: string }[]
    cells: { value: unknown }[]
    cached: boolean
  }
}
let next = 0
function client(engine = spawn(ENGINE_PATH)) {
  const waiting = new Map<string, (answer: Answer) => void>()
  engine.stdout.on('line', (line: string) => {
    const answer = JSON.parse(line) as Answer & { requestId: string }
    waiting.get(answer.requestId)?.(answer)
  })
  return (command: string, input: object, requestId = String(++next)) =>
    new Promise<Answer>((resolve) => {
      waiting.set(requestId, resolve)
      engine.stdin.write(`${JSON.stringify({ version: 1, requestId, command, ...input })}\n`)
    })
}
const firstRows = (sessionId: string, sheetId: string) => ({
  sessionId,
  sheetId,
  range: { startRow: 0, endRow: 1, startColumn: 0, endColumn: 2 },
})

beforeAll(async () => {
  // `npm run build:engine` makes this file.
  const module = file('../engine/dist/xlsx-engine.wasm')
  vi.stubGlobal(
    'fetch',
    async () => new Response(module, { headers: { 'Content-Type': 'application/wasm' } }),
  )
  await loadEngine('engine')
  makeDirs('/tmp')
  makeDirs('/work')
})

test('opens a workbook, reads cells, and leaves nothing behind when it closes', async () => {
  placeFile('/work/sales.xlsx', sales)
  const request = client()
  const { result } = await request('open', { path: '/work/sales.xlsx', locale: 'ko' })
  const range = await request('read_range', firstRows(result.sessionId, result.sheets[0]!.id))
  expect(range.result.cells.map((c) => c.value)).toEqual([
    '월',
    '지점',
    '매출',
    '1월',
    '동부',
    4510000,
  ])
  expect(readdirSync('/tmp')).toHaveLength(1)
  expect((await request('close', { sessionId: result.sessionId })).ok).toBe(true)
  expect(readdirSync('/tmp')).toEqual([])
})

test('closing a sheet of many rows removes all of its temporary files and frees them', async () => {
  const parts = unzipSync(sales)
  const rows = Array.from(
    { length: 5000 },
    (_, row) => `<row r="${row + 1}"><c r="A${row + 1}"><v>${row}</v></c></row>`,
  )
  parts['xl/worksheets/sheet1.xml'] = strToU8(
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
      `<sheetData>${rows.join('')}</sheetData></worksheet>`,
  )
  placeFile('/work/many.xlsx', zipSync(parts))
  const request = client()
  const { result } = await request('open', { path: '/work/many.xlsx', locale: 'ko' })
  const { sessionId, sheets } = result
  const range = { startRow: 4999, endRow: 4999, startColumn: 0, endColumn: 0 }
  const read = await request('read_range', { sessionId, sheetId: sheets[0]!.id, range })
  expect(read.result.cells.map((c) => c.value)).toEqual([4999])
  const folder = `/tmp/${readdirSync('/tmp')[0]}`
  const buffers = readdirSync(folder).map((name) => {
    const { data } = lookup(`${folder}/${name}`) as File
    return data.buffer
  })
  expect(buffers.length).toBeGreaterThan(10)
  expect(await request('close', { sessionId })).toMatchObject({ ok: true })
  expect(readdirSync('/tmp')).toEqual([])
  for (const buffer of buffers) expect(buffer).toMatchObject({ detached: true })
})

test('writes an archive in which only the replaced part differs', async () => {
  placeFile('/work/sales.xlsx', sales)
  placeFile('/work/part.xml', '<a/>')
  const answer = await client()('save_archive', {
    sourcePath: '/work/sales.xlsx',
    targetPath: '/work/out.xlsx',
    replacements: [{ name: 'xl/theme/theme1.xml', contentPath: '/work/part.xml' }],
    removals: [],
    additions: [],
  })
  expect(answer.ok).toBe(true)
  const before = unzipSync(sales)
  const after = unzipSync(readWeb('/work/out.xlsx') as Uint8Array)
  expect(strFromU8(after['xl/theme/theme1.xml']!)).toBe('<a/>')
  const changed = Object.keys(before).filter((n) => !Buffer.from(before[n]!).equals(after[n]!))
  expect(changed).toEqual(['xl/theme/theme1.xml'])
})

test('a panic in a recalculation fails that request and keeps the open workbook', async () => {
  const parts = unzipSync(sales)
  parts['xl/styles.xml'] = strToU8(
    '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
      '<fonts count="1"><font/></fonts><cellStyleXfs count="1"><xf/></cellStyleXfs>' +
      '<cellXfs count="5"><xf fontId="1"/><xf fontId="1"/><xf fontId="1"/><xf fontId="1"/><xf fontId="1"/></cellXfs></styleSheet>',
  )
  placeFile('/work/odd.xlsx', zipSync(parts))
  const request = client()
  const { result } = await request('open', { path: '/work/odd.xlsx', locale: 'ko' })
  const range = { startRow: 1, endRow: 1, startColumn: 4, endColumn: 4 }
  const reads = [{ sheet: result.sheets[0]!.name, range }]
  const recalc = { path: '/work/odd.xlsx', edits: [], reads }
  const failed = await request('recalc_cells', recalc)
  expect(failed).toMatchObject({ ok: false, error: { code: 'engine_panicked' } })
  const rows = await request('read_range', firstRows(result.sessionId, result.sheets[0]!.id))
  expect(rows.result.cells).toHaveLength(6)
  expect((await request('recalc_cells', recalc)).ok).toBe(false)
})

test('closing a workbook drops its recalculation model', async () => {
  placeFile('/work/sales.xlsx', sales)
  const request = client()
  const { result } = await request('open', { path: '/work/sales.xlsx', locale: 'ko' })
  const range = { startRow: 1, endRow: 1, startColumn: 4, endColumn: 4 }
  const reads = [{ sheet: result.sheets[0]!.name, range }]
  const recalc = { path: '/work/sales.xlsx', edits: [], reads }
  expect((await request('recalc_cells', recalc)).result.cached).toBe(false)
  expect((await request('recalc_cells', recalc)).result.cached).toBe(true)
  await request('close', { sessionId: result.sessionId })
  expect((await request('recalc_cells', recalc)).result.cached).toBe(false)
})

test('a cancel reaches a queued request on a file', async () => {
  placeFile('/work/sales.xlsx', sales)
  placeFile('/work/part.xml', '<a/>')
  const request = client()
  const replacements = [{ name: 'xl/theme/theme1.xml', contentPath: '/work/part.xml' }]
  const target = '/work/cancelled.xlsx'
  const save = request(
    'save_archive',
    {
      sourcePath: '/work/sales.xlsx',
      targetPath: target,
      replacements,
      removals: [],
      additions: [],
    },
    'save',
  )
  void request('cancel', { targetRequestId: 'save' })
  expect(await save).toMatchObject({ ok: false, error: { code: 'cancelled' } })
  expect(existsSync(target)).toBe(false)
})
