import { execFileSync, fork, spawn } from 'node:child_process'
import { existsSync, realpathSync, symlinkSync, mkdtempSync, renameSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { unzipSync, zipSync } from 'fflate'
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from 'vitest'
import {
  answerTo,
  bytesOf,
  editingProcesses,
  node,
  ownFolder,
  project,
  run,
  sample,
  copyOfPackageWith,
  xmlOf,
} from './library'
import type { EditRequest } from '../contract'
import { leastMemoryMb } from '../size'
import { calculatedIn, set, shop, workbookOf, type CellGiven } from './workbooks'

const deck = sample('plan.pptx')
const request = { source: deck, edits: [] }

afterEach(() => expect(editingProcesses()).toEqual([]))

let connections = 0
let port = 0
const server = createServer((_, response) => response.end()).on('connection', () => connections++)
beforeAll(async () => {
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  port = (server.address() as AddressInfo).port
})
afterAll(() => void server.close())

const PROBE = `
const attempts = {
  write: ({ file }) => require('node:fs').writeFileSync(file, 'x'),
  database: ({ file }) => new (require('node:sqlite').DatabaseSync)(file + '.db').exec('create table t (a)'),
  readElsewhere: () => require('node:fs').readFileSync('/etc/hosts'),
  program: () => require('node:child_process').execFileSync('/usr/bin/true'),
  thread: () => new (require('node:worker_threads').Worker)('', { eval: true }),
  fetch: ({ port }) => fetch('http://127.0.0.1:' + port),
  socket: ({ port }) => new Promise((resolve, reject) => {
    require('node:net').connect(port, '127.0.0.1').on('connect', resolve).on('error', reject)
  }),
}
process.once('message', async ({ request: { edits: [where] } }) => {
  const answer = {}
  for (const [name, attempt] of Object.entries(attempts))
    answer[name] = await (async () => attempt(where))().then(
      () => 'worked',
      (error) => error.code ?? error.cause?.code,
    )
  process.send(answer)
})
`

const REFUSED = {
  write: 'ERR_ACCESS_DENIED',
  database: 'ERR_UNKNOWN_BUILTIN_MODULE',
  readElsewhere: 'ERR_ACCESS_DENIED',
  program: 'ERR_ACCESS_DENIED',
  thread: 'ERR_ACCESS_DENIED',
  fetch: 'ERR_ACCESS_DENIED',
  socket: 'ERR_ACCESS_DENIED',
}

test('the process can not write, read elsewhere, start programs or threads, or use the network', async () => {
  const folder = copyOfPackageWith({ 'child.cjs': PROBE })
  const where = { op: 'probe', port, file: join(folder, 'written') }

  expect(await answerTo({ request: { source: deck, edits: [where] }, folder })).toEqual(REFUSED)
  expect(connections).toBe(0)
  expect(existsSync(where.file)).toBe(false)

  const unlocked = fork(join(folder, 'node_modules/clara-office-files/child.cjs'), {
    execPath: node,
    execArgv: [],
  })
  const answer = new Promise((resolve) => unlocked.once('message', resolve))
  unlocked.send({ request: { edits: [where] } })
  expect(new Set(Object.values((await answer) as object))).toEqual(new Set(['worked']))
  expect(connections).toBe(2)
  unlocked.kill()
  await new Promise((resolve) => unlocked.once('close', resolve))
})

test('the flags and environment of the caller do not open the process', async () => {
  const folder = copyOfPackageWith({ 'child.cjs': PROBE })
  const where = { op: 'probe', port, file: join(folder, 'written') }
  const open = [
    '--permission',
    '--allow-child-process',
    '--allow-fs-read=*',
    '--allow-fs-write=*',
    '--allow-net',
    '--allow-worker',
  ]
  const request = { source: deck, edits: [where] }
  const byFlags = { request, folder, flags: open }
  const byEnvironment = { request, folder, env: { NODE_OPTIONS: open.join(' ') } }
  for (const caller of [byFlags, byEnvironment]) expect(await answerTo(caller)).toEqual(REFUSED)
})

describe('a process that does not answer', () => {
  const endless = 'process.once("message", () => { for (;;); })'
  test('is ended at the limit on time', async () => {
    const folder = copyOfPackageWith({ 'child.cjs': endless })
    expect(await answerTo({ request, folder, limits: { timeMs: 500 } })).toEqual({
      status: 'tooLarge',
      limit: 'time',
      reason: expect.stringContaining('500 ms'),
    })
  })

  test.each([
    ['outside the heap', 'Buffer.alloc(1 << 24, 1)'],
    ['in the heap', 'Array.from({ length: 1 << 16 }, () => ({}))'],
  ])('is ended at the limit on memory %s', async (_, piece) => {
    const folder = copyOfPackageWith({
      'child.cjs': `const kept = []
        process.once("message", () => { for (;;) kept.push(${piece}) })`,
    })
    expect(await answerTo({ request, folder, limits: { memoryMb: 300 } })).toEqual({
      status: 'tooLarge',
      limit: 'memory',
      reason: expect.stringContaining('300 MB'),
    })
  })

  test.each([
    ['is stopped', 'process.abort()', 'SIGABRT'],
    ['ends', 'process.exit(3)', 'code 3'],
    ['throws', 'throw new Error("out of order")', 'out of order'],
  ])('has crashed when it %s', async (_, end, reason) => {
    const folder = copyOfPackageWith({ 'child.cjs': `process.once("message", () => { ${end} })` })
    expect(await answerTo({ request, folder })).toEqual({
      status: 'failed',
      edit: null,
      step: 'crash',
      earlierEdit: null,
      reason: expect.stringContaining(reason),
      places: [],
    })
  })

  test('has crashed when it ends before it takes the file', async () => {
    const folder = copyOfPackageWith({ 'child.cjs': 'process.exit(4)' })
    const source = Buffer.alloc(1 << 25)
    expect(await answerTo({ request: { source, edits: [] }, folder })).toMatchObject({
      status: 'failed',
      step: 'crash',
    })
  })
})

describe('the size of the text in a file', () => {
  const MB = 2 ** 20
  const zipWith = (parts: Record<string, Uint8Array>) => zipSync({ ...unzipSync(shop), ...parts })
  const large = zipWith({ 'xl/worksheets/sheet9.xml': new Uint8Array(32 * MB) })
  const least = leastMemoryMb([large], 'edit')
  const EDIT = 'library.edit(request, limits)'
  const READ = 'library.read({ source: request.source }, limits)'
  const answered = async (request: EditRequest, memoryMb: number, call = EDIT) => {
    const folder = copyOfPackageWith({ 'child.cjs': 'process.exit(4)' })
    return answerTo({ request, folder, call, limits: { memoryMb } })
  }
  const STARTED = { status: 'failed', step: 'crash' }
  const TOO_LARGE = { status: 'tooLarge', limit: 'memory' }

  test('is enough to refuse it before a process starts', async () => {
    const request = { source: large, edits: [] }
    expect(await answered(request, least - 1)).toMatchObject(TOO_LARGE)
    expect(await answered(request, least + 1)).toMatchObject(STARTED)
  })

  test('is enough to refuse to read it, which takes less', async () => {
    const request = { source: large, edits: [] }
    const least = leastMemoryMb([large], 'read')
    expect(await answered(request, least - 1, READ)).toMatchObject(TOO_LARGE)
    expect(await answered(request, least + 1, READ)).toMatchObject(STARTED)
  })

  test('counts that of a file to append as well', async () => {
    const edits = [{ op: 'append_document', bytes: large }]
    expect(await answered({ source: large, edits }, least + 1)).toMatchObject(TOO_LARGE)
    expect(await answered({ source: large, edits }, 2 * least + 1)).toMatchObject(STARTED)
  })

  test('says nothing of a file that is refused for another reason', async () => {
    const noOfficeFile = zipSync({ 'word/document.xml': new Uint8Array(32 * MB) })
    const withPartOver512MB = Buffer.from(large)
    const entry = withPartOver512MB.lastIndexOf(Buffer.from([0x50, 0x4b, 1, 2]))
    withPartOver512MB.writeUInt32LE(600 * MB, entry + 24)
    for (const source of [noOfficeFile, withPartOver512MB])
      expect(await answered({ source, edits: [] }, least - 1)).toMatchObject(STARTED)
  })

  test.each([
    ['a file of no Office format', new Uint8Array(1), null],
    ['a file of another format', deck, 0],
  ])('says nothing of a file to append to %s', async (_, source, edit) => {
    const edits = [{ op: 'append_document', bytes: large }]
    const answer = await answerTo({ request: { source, edits }, limits: { memoryMb: least - 1 } })
    expect(answer).toMatchObject({ status: 'unsupported', edit })
  })

  test('leaves out pictures and other parts', async () => {
    const source = zipWith({ 'xl/media/image9.png': new Uint8Array(64 * MB) })
    expect(await answered({ source, edits: [] }, least)).toMatchObject(STARTED)
  })
})

test('the limits end the work on a real deck', async () => {
  expect(await answerTo({ request, limits: { timeMs: 1 } })).toMatchObject({ limit: 'time' })
  for (const memoryMb of [1, 2, 40])
    expect(await answerTo({ request, limits: { memoryMb } })).toMatchObject({ limit: 'memory' })
})

describe('a workbook', () => {
  const change = [set('Sales', 'B2', 200)]

  test('is calculated and saved in the locked process, and in the process of the caller', async () => {
    const answers = [
      await answerTo({ request: { source: shop, edits: change } }),
      await answerTo({
        request: { source: shop, edits: change },
        entry: 'clara-office-files/in-process',
        call: 'library.edit(request)',
      }),
    ]
    for (const answer of answers) {
      expect(calculatedIn(answer)).toContain('Report!B1')
      expect(xmlOf(bytesOf(answer), 'xl/worksheets/sheet3.xml')).toContain(
        '<f>SUM(Total)</f><v>1100</v>',
      )
    }
  })

  test('is too large when the engine needs more than the limit on memory', async () => {
    const cells: Record<string, CellGiven> = {}
    for (let row = 1; row <= 20_000; row++) {
      for (const column of 'ABCDEFGH') cells[column + row] = row
      cells[`I${row}`] = { formula: `SUM(A${row}:H${row})`, value: 8 * row }
    }
    const large = workbookOf({ sheets: [{ name: 'Sales', cells }] })
    const limits = { memoryMb: 400 }
    bytesOf(await answerTo({ request: { source: shop, edits: change }, limits }))
    expect(await answerTo({ request: { source: large, edits: change }, limits })).toEqual({
      status: 'tooLarge',
      limit: 'memory',
      reason: expect.stringContaining('400 MB'),
    })
  })

  test('takes "allowStaleFormulas" in both, and refuses another value for it', async () => {
    const request = { source: shop, edits: [set('Report', 'B8', 20)], allowStaleFormulas: true }
    expect(await answerTo({ request })).toMatchObject({
      status: 'done',
      staleFormulas: [{ sheet: 'Report', range: 'B7' }],
    })
    const wrong = { ...request, allowStaleFormulas: 'yes' as unknown as boolean }
    expect((await run({ request: wrong })).error).toContain('"allowStaleFormulas"')
  })
})

describe('a caller', () => {
  const printedBy = (folder: string, program: string, start = '') =>
    execFileSync(
      'sh',
      ['-c', `${start} exec "$0" --input-type=module --eval "$1"`, node, program],
      {
        cwd: folder,
        encoding: 'utf8',
      },
    )
  const start = `import { edit } from 'clara-office-files'
    const request = { source: new Uint8Array(1), edits: [] }`

  test('that was busy when the answer came still gets it', () => {
    const folder = copyOfPackageWith({
      'child.cjs': "process.once('message', () => process.send({ status: 'done' }))",
    })
    const program = `${start}
      const answer = edit(request, { timeMs: 2000 })
      setImmediate(() => { const until = Date.now() + 2500; while (Date.now() < until); })
      console.log((await answer).status)`
    expect(printedBy(folder, program)).toBe('done\n')
  })

  test('that can not start a process gets an error it can catch', () => {
    const program = `${start}
      const calls = Array.from({ length: 40 }, () => edit(request))
      const results = await Promise.allSettled(calls)
      console.log(results.some(({ reason }) => reason?.code === 'EMFILE'))`
    expect(printedBy(project, program, 'ulimit -n 64;')).toBe('true\n')
  })
})

test('the process ends when its caller is gone', async () => {
  const folder = copyOfPackageWith({
    'in-process.cjs': `exports.edit = () => {
      process.title = 'working ' + process.argv[1]
      return new Promise(() => setInterval(() => {}, 1000))
    }`,
  })
  const caller = spawn(
    node,
    ['--eval', "require('clara-office-files').edit({ source: new Uint8Array(1), edits: [] })"],
    { cwd: folder, stdio: 'ignore' },
  )
  const working = expect.stringMatching(/^working /)
  await vi.waitFor(() => expect(editingProcesses()).toEqual([working]), { timeout: 20_000 })
  caller.kill('SIGKILL')
  await vi.waitFor(() => expect(editingProcesses()).toEqual([]), { timeout: 20_000 })
})

test.each([null, undefined])('%s in the list of edits is unsupported', async (edit) => {
  const edits = [edit] as unknown as EditRequest['edits']
  expect(await answerTo({ request: { source: deck, edits } })).toMatchObject({
    status: 'unsupported',
    edit: 0,
  })
})

test('an edit can hold bytes', async () => {
  const folder = copyOfPackageWith({
    'child.cjs': `process.once("message", ({ request: { edits: [{ document }] } }) =>
      process.send({ isBytes: document instanceof Uint8Array, bytes: document }))`,
  })
  const edits = [{ op: 'any', document: Uint8Array.of(0, 128, 255) }]
  const answer = await answerTo({ request: { source: deck, edits }, folder })
  expect(answer).toEqual({ isBytes: true, bytes: Uint8Array.of(0, 128, 255) })
})

test.each([[[]], [['--preserve-symlinks']]])(
  'it runs where the package folder is a link %j',
  async (flags) => {
    const folder = copyOfPackageWith({})
    const store = mkdtempSync(join(ownFolder, 'store-'))
    const link = join(folder, 'node_modules/clara-office-files')
    renameSync(link, join(store, 'files'))
    symlinkSync(join(store, 'files'), link)
    expect(realpathSync(link)).not.toBe(link)
    bytesOf(await answerTo({ request, folder, flags }))
  },
)

test.each([
  [{ request: { ...request, source: 'text' as unknown as Uint8Array } }, '"source"'],
  [{ request: { source: deck } as typeof request }, '"edits"'],
  [{ request, limits: { timeMs: 0 } }, '"timeMs"'],
  [{ request, limits: { timeMs: Infinity } }, '"timeMs"'],
  [{ request, limits: { memoryMb: Number.NaN } }, '"memoryMb"'],
  [{ request, limits: { memoryMb: 1e21 } }, '"memoryMb"'],
])('a wrong argument is an error of the caller %#', async (options, message) => {
  expect((await run(options)).error).toContain(message)
})

test('reading and the list of what is possible come from a process of their own too', async () => {
  const reading = await run({ request, call: 'library.read(request)' })
  expect(reading.answer).toMatchObject({ status: 'done', content: { slides: [{}, {}, {}] } })
  const listing = await run({ request, call: 'library.capabilities()' })
  expect(listing.answer).toMatchObject({
    xlsx: expect.arrayContaining([expect.objectContaining({ op: 'set_cell' })]),
    pptx: expect.arrayContaining([expect.objectContaining({ op: 'pasteSlide' })]),
  })
})

test('edits that the program changes after the call are done as they were', async () => {
  const text = (text: string) => [{ runs: [{ text }] }]
  const edits = [{ op: 'setText', target: { slide: 0, el: 'e_2' }, paragraphs: text('asked') }]
  const call = `(() => {
    const answer = library.edit(request)
    request.edits[0].paragraphs[0].runs[0].text = 'later'
    return answer
  })()`
  for (const entry of ['clara-office-files', 'clara-office-files/in-process']) {
    const { answer } = await run({ request: { source: deck, edits }, entry, call })
    expect(xmlOf(bytesOf(answer!), 'ppt/slides/slide1.xml')).toContain('<a:t>asked</a:t>')
  }
})
