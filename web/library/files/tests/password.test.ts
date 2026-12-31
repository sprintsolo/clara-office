import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import CFB from 'cfb'
import { strToU8, unzipSync, zipSync } from 'fflate'
import { afterEach, describe, expect, test } from 'vitest'
import {
  decryptOoxml,
  encryptOoxml,
  isEncryptedOoxml,
} from '../../../../packages/electron-utils/src/ooxml-encryption'
import type { Edit, EditAnswer, EditRequest, Limits } from '../contract'
import { leastMemoryMb } from '../size'
import {
  answerTo,
  bytesOf,
  changedParts,
  copyOfPackageWith,
  editingProcesses,
  inRepo,
  installed,
  run,
  sample,
  type Run,
} from './library'
import { set, shop } from './workbooks'

const PASSWORD = 'Aé 한글-7#pass'
const READ = 'library.read(request)'
const IN_PLACE = 'clara-office-files/in-process'
const lock = (file: Uint8Array, password = PASSWORD) => encryptOoxml(Buffer.from(file), password)
const unlock = (file: Uint8Array, password = PASSWORD) => decryptOoxml(Buffer.from(file), password)
const fixture = (name: string) => inRepo(`apps/docs/tests/encrypted-fixtures/${name}`)
const report = sample('report.docx')
const bold: Edit = { op: 'setFont', target: { blockIndexes: [3] }, bold: true }
const agile = createRequire(import.meta.url)('officecrypto-tool/src/crypto/ecma376_agile') as {
  encrypt(file: Buffer, password: string): Buffer
}
const FILES: [name: string, file: Uint8Array, edit: Edit, changed: string][] = [
  ['.docx', report, bold, 'word/document.xml'],
  ['.xlsx', shop, set('Sales', 'B2', 200), 'xl/worksheets/sheet1.xml'],
]

afterEach(() => expect(editingProcesses()).toEqual([]))

async function answerWithoutPassword(options: Run): Promise<EditAnswer> {
  const { answer, error, stderr } = await run(options)
  if (!answer) throw new Error(error ?? stderr)
  const { password } = options.request
  if (password) {
    const said = JSON.stringify(answer.status === 'done' ? answer.changes : answer) + stderr
    expect(said).not.toContain(password)
  }
  if (answer.status !== 'done') expect(answer).not.toHaveProperty('bytes')
  return answer
}
const edited = (source: Uint8Array, password: string | undefined, ...edits: Edit[]) =>
  answerWithoutPassword({ request: { source, edits, password } })
const readOf = (source: Uint8Array, password?: string) =>
  answerWithoutPassword({ request: { source, password } as EditRequest, call: READ })

const MISSING = { status: 'locked', password: 'missing', reason: expect.any(String) }
const WRONG = { status: 'locked', password: 'wrong', reason: expect.any(String) }

describe.each(FILES)('a %s file with a password', (_, file, edit, changed) => {
  test('is read as the same file without one', async () => {
    const open = await readOf(file)
    expect(open.status).toBe('done')
    expect(await readOf(lock(file), PASSWORD)).toEqual(open)
  })

  test('is edited, and comes back with the same password', async () => {
    const answer = await edited(lock(file), PASSWORD, edit)
    const after = bytesOf(answer)
    expect(isEncryptedOoxml(Buffer.from(after))).toBe(true)
    await expect(unlock(after, 'another')).rejects.toMatchObject({ reason: 'wrong-password' })
    expect(await readOf(after)).toEqual(MISSING)
    expect((await readOf(after, PASSWORD)).status).toBe('done')

    const open = await edited(file, undefined, edit)
    const unlocked = await unlock(after)
    expect(changedParts(file, unlocked)).toContain(changed)
    expect(changedParts(bytesOf(open), unlocked).filter((name) => name !== CORE)).toEqual([])
    expect(changedParts(file, unlocked)).toEqual(changedParts(file, bytesOf(open)))
    expect({ ...answer, bytes: null }).toEqual({ ...open, bytes: null })
  })

  test('is told apart without its password and with another one', async () => {
    const source = lock(file)
    expect(await edited(source, undefined, edit)).toEqual(MISSING)
    expect(await edited(source, '', edit)).toEqual(MISSING)
    expect(await edited(source, 'another', edit)).toEqual(WRONG)
    expect(await edited(source, `${PASSWORD} `, edit)).toEqual(WRONG)
    expect(await readOf(source)).toEqual(MISSING)
    expect(await readOf(source, 'another')).toEqual(WRONG)
  })

  test('is worked on in the process of the caller, too', async () => {
    const request = { source: lock(file), edits: [edit], password: PASSWORD }
    const after = bytesOf(await answerWithoutPassword({ request, entry: IN_PLACE }))
    expect(changedParts(file, await unlock(after))).toContain(changed)
    expect(
      await answerWithoutPassword({
        request: { ...request, password: 'another' },
        entry: IN_PLACE,
      }),
    ).toEqual(WRONG)
    expect(await answerWithoutPassword({ request, entry: IN_PLACE, call: READ })).toMatchObject({
      status: 'done',
    })
  })

  test('is not appended, and its lock is the reason', async () => {
    const append = { op: 'append_document', bytes: lock(file) }
    for (const [source, password] of [
      [file, undefined],
      [lock(file), PASSWORD],
    ] as const)
      expect(await edited(source, password, edit, append)).toEqual({
        status: 'unsupported',
        edit: 1,
        reason: 'The second file: The file is protected with a password.',
      })
  })

  test('without one, a password changes nothing', async () => {
    const answer = await edited(file, PASSWORD, edit)
    const open = await edited(file, undefined, edit)
    expect(isEncryptedOoxml(Buffer.from(bytesOf(answer)))).toBe(false)
    expect(changedParts(bytesOf(open), bytesOf(answer)).filter((name) => name !== CORE)).toEqual([])
    expect(await readOf(file, PASSWORD)).toEqual(await readOf(file))
  })
})

const CORE = 'docProps/core.xml'

test.each([
  ['Korean letters', '비밀번호'],
  ['Korean letters in parts', '비밀번호'.normalize('NFD')],
  ['an emoji', 'key 🔑'],
  ['spaces at the ends', '  open sesame  '],
  ['255 characters', 'x'.repeat(255)],
])('a password with %s is kept as it is', async (_, password) => {
  for (const [, file, edit, changed] of FILES) {
    const after = bytesOf(await edited(lock(file, password), password, edit))
    expect(changedParts(file, await unlock(after, password))).toContain(changed)
    await expect(unlock(after, password.trim().slice(1))).rejects.toThrow()
  }
})

test('a password that is too long to be set again opens the file, and no edited one comes back', async () => {
  const password = 'x'.repeat(256)
  const locked = Buffer.from(agile.encrypt(Buffer.from(report), password))
  expect((await readOf(locked, password)).status).toBe('done')
  expect(await edited(locked, password, bold)).toEqual({
    status: 'unsupported',
    edit: null,
    reason: expect.stringContaining('255'),
  })
})

test.each([
  ['agile', 'office-agile-password.docx', 'office-agile-plain.docx'],
  ['standard', 'office-standard-password.docx', 'office-standard-plain.docx'],
])('a file that Office locked in the %s way is edited', async (_, locked, plain) => {
  const password = 'Password1234_'
  expect(await readOf(fixture(locked), password)).toEqual(await readOf(fixture(plain)))
  expect(await readOf(fixture(locked), 'Password1234')).toEqual(WRONG)
  const edit = { op: 'insert_content', html: '<p>New</p>', afterBlockIndex: 0 }
  const after = await unlock(bytesOf(await edited(fixture(locked), password, edit)), password)
  const open = bytesOf(await edited(fixture(plain), undefined, edit))
  expect(changedParts(open, after).filter((name) => name !== CORE)).toEqual([])
})

function withStreams(file: Uint8Array, change: (streams: Record<string, Buffer>) => void): Buffer {
  const names = ['EncryptionInfo', 'EncryptedPackage']
  const from = CFB.read(Buffer.from(file), { type: 'buffer' })
  const streams = Object.fromEntries(
    names.map((name) => [name, Buffer.from(CFB.find(from, `/${name}`)!.content as Uint8Array)]),
  )
  change(streams)
  const to = CFB.utils.cfb_new()
  for (const [name, content] of Object.entries(streams)) CFB.utils.cfb_add(to, name, content)
  return Buffer.from(CFB.write(to, { type: 'buffer' }) as Uint8Array)
}
const withInfo = (from: string, to: string) =>
  withStreams(lock(report), (streams) => {
    const xml = streams.EncryptionInfo!.toString('latin1')
    expect(xml).toContain(from)
    streams.EncryptionInfo = Buffer.from(xml.replaceAll(from, to), 'latin1')
  })

describe('a lock that GenOffice does not open is not a wrong password', () => {
  const standard = (flags: number, algorithm: number, bits: number) => () =>
    withStreams(fixture('office-standard-password.docx'), ({ EncryptionInfo: info }) => {
      for (const at of [4, 12]) info!.writeUInt32LE(flags, at)
      info!.writeUInt32LE(algorithm, 20)
      info!.writeUInt32LE(bits, 28)
    })
  test.each([
    ['of the extensible kind', () => withInfo('\x04\0\x04\0', '\x04\0\x03\0')],
    ['with RC4', standard(0x04, 0x6801, 128)],
    ['in the standard way with 256 bits', standard(0x24, 0x6610, 256)],
    ['with another chaining', () => withInfo('ModeCBC', 'ModeCFB')],
    ['with another cipher', () => withInfo('"AES"', '"RC2"')],
    ['with a hash that nobody knows', () => withInfo('SHA512', 'SHA999')],
  ])('%s', async (_, source) => {
    const answer = { status: 'unsupported', edit: null, reason: expect.any(String) }
    expect(await edited(source(), PASSWORD, bold)).toEqual(answer)
    expect(await readOf(source(), PASSWORD)).toEqual(answer)
  })
})

test('a file that its rights lock, and no password, is not supported', async () => {
  const source = withStreams(lock(report), (streams) => delete streams.EncryptionInfo)
  for (const password of [undefined, PASSWORD])
    expect(await edited(source, password, bold)).toEqual({
      status: 'unsupported',
      edit: null,
      reason: 'The file is locked in a way that has no password.',
    })
})

describe('a locked file that was damaged gets an answer', () => {
  const zeroed = (from: number, to?: number) => () =>
    withStreams(lock(report), ({ EncryptedPackage: file }) => file!.subarray(from, to).fill(0))
  test.each([
    ['at its start', zeroed(8, 4096), { status: 'failed', step: 'open' }],
    ['in the middle', zeroed(4096, 8192), { status: 'failed' }],
    ['at its end', zeroed(-2048), { status: 'failed', step: 'open' }],
    ['by a cut', () => lock(report).subarray(0, 8000), {}],
    ['in what says how it is locked', () => withInfo('<keyData', '<keyDate'), {}],
    ['down to its first bytes', () => lock(report).subarray(0, 600), {}],
  ])('%s', async (_, source, expected) => {
    const answer = await edited(source(), PASSWORD, bold)
    expect(answer).toMatchObject(expected)
    expect(['failed', 'unsupported']).toContain(answer.status)
  })
})

describe('an edit that does not end with a file says nothing of the password', () => {
  const locked = lock(report)
  const hasNoEnd = withInfo('spinCount="100000"', 'spinCount="9e9999"')
  const dying = (end: string) => ({
    folder: copyOfPackageWith({ 'child.cjs': `process.once('message', () => { ${end} })` }),
  })
  const LIST: [string, unknown, Partial<Run> & { source?: Uint8Array; edit?: Edit }][] = [
    [
      'a wrong place',
      { status: 'failed', step: 'address' },
      { edit: { ...bold, target: { blockIndexes: [999] } } },
    ],
    ['a wrong field', { status: 'failed', step: 'apply' }, { edit: { ...bold, bold: 'yes' } }],
    ['another edit', { status: 'unsupported', edit: 0 }, { edit: { op: 'no_such_edit' } }],
    [
      'the limit on time',
      { status: 'tooLarge', limit: 'time' },
      { source: hasNoEnd, limits: { timeMs: 2000 } },
    ],
    ['the limit on memory', { status: 'tooLarge', limit: 'memory' }, { limits: { memoryMb: 60 } }],
    ['an error', { status: 'failed', step: 'crash' }, dying('throw new Error("out of order")')],
    ['a crash', { status: 'failed', step: 'crash' }, dying('process.abort()')],
  ]
  test.each(LIST)('%s', async (_, expected, { source = locked, edit = bold, ...options }) => {
    const request = { source, edits: [edit], password: PASSWORD }
    expect(await answerWithoutPassword({ request, ...options })).toMatchObject(expected as object)
  })
})

test.each([
  ['has another password', '.encrypt($1, { password: "another" })'],
  ['is damaged', '.encrypt($1, { password$2 }).fill(0, 9000)'],
])('an edited file whose lock %s is not handed out', async (_, spoiled) => {
  const program = readFileSync(join(installed, 'in-process.cjs'), 'utf8')
  const locks = /\.encrypt\((\w+), \{ password(: \w+)? \}\)/g
  expect(program.match(locks)).toHaveLength(1)
  const folder = copyOfPackageWith({ 'in-process.cjs': program.replace(locks, spoiled) })
  const request = { source: lock(report), edits: [bold], password: PASSWORD }
  expect(await answerWithoutPassword({ request, folder })).toMatchObject({
    status: 'failed',
    step: 'check',
  })
})

test('the password is in no argument and no variable of the process', async () => {
  const folder = copyOfPackageWith({
    'child.cjs': `process.once('message', ({ request }) => process.send({
      status: 'unsupported', given: request.password.length,
      reason: JSON.stringify([process.argv, process.execArgv, process.env, process.title]),
    }))`,
  })
  const request = { source: lock(report), edits: [], password: PASSWORD }
  expect(await answerWithoutPassword({ request, folder })).toMatchObject({ given: PASSWORD.length })
})

describe('a file of another kind keeps its answer', () => {
  const deck = sample('plan.pptx')
  test('a presentation is not supported once its password shows what it is', async () => {
    const answer = {
      status: 'unsupported',
      edit: null,
      reason: 'The file is protected with a password.',
    }
    expect(await edited(lock(deck), PASSWORD)).toEqual(answer)
    expect(await readOf(lock(deck), PASSWORD)).toEqual(answer)
    expect(await edited(lock(deck), undefined)).toEqual(MISSING)
    expect(await edited(lock(deck), 'another')).toEqual(WRONG)
  })

  test.each([
    ['.doc', 'packages/file-parse/tests/fixtures/legacy-sample.doc'],
    ['.xls', 'apps/sheets/tests/fixtures/password-to-open.xls'],
  ])('%s', async (_, path) => {
    const answer = {
      status: 'unsupported',
      edit: null,
      reason: 'The file has an older Office format, such as .doc, .xls or .ppt.',
    }
    for (const password of [undefined, 'password', PASSWORD])
      expect(await edited(inRepo(path), password)).toEqual(answer)
  })

  test('.odt', async () => {
    const source = zipSync({
      mimetype: strToU8('application/vnd.oasis.opendocument.text'),
      'META-INF/manifest.xml': strToU8('<manifest:encryption-data/>'),
      'content.xml': strToU8('locked'),
    })
    for (const password of [undefined, PASSWORD])
      expect(await edited(source, password)).toEqual({
        status: 'unsupported',
        edit: null,
        reason: 'The file was not recognised as a Word, Excel, PowerPoint or PDF file.',
      })
  })
})

describe('a locked file has the limits of the open one', () => {
  const MB = 2 ** 20
  const same = async (file: Uint8Array, limits: Limits, more: Edit[] = []) => {
    const edits = [set('Sales', 'B2', 200), ...more]
    const open = await answerTo({ request: { source: file, edits }, limits })
    const request = { source: lock(file), edits, password: PASSWORD }
    expect(await answerWithoutPassword({ request, limits })).toEqual(open)
    return open
  }
  const large = zipSync({
    ...unzipSync(shop),
    'xl/worksheets/sheet9.xml': new Uint8Array(32 * MB),
  })
  const least = leastMemoryMb([large], 'edit')

  test('on the memory for its text', async () => {
    const answer = await same(large, { memoryMb: least - 1 })
    expect(answer).toMatchObject({ status: 'tooLarge', limit: 'memory' })
  })

  test('on the memory for its text and that of a file to append', async () => {
    const append = { op: 'append_document', bytes: large }
    const answer = await same(large, { memoryMb: 2 * least - 1 }, [append])
    expect(answer).toMatchObject({ status: 'tooLarge', limit: 'memory' })
  })

  test('on the number of its parts', async () => {
    const parts = Array.from({ length: 10_001 }, (_, index) => [`${index}.bin`, new Uint8Array()])
    const file = zipSync({ ...unzipSync(shop), ...Object.fromEntries(parts) })
    expect(await same(file, {})).toMatchObject({ status: 'tooLarge', limit: 'size' })
  })
})

test('a password that is no text is an error of the caller', async () => {
  for (const password of [7, null, ['x'], Buffer.from('x')])
    for (const call of ['library.edit(request)', READ])
      for (const entry of ['clara-office-files', IN_PLACE]) {
        const request = { source: report, edits: [], password } as unknown as EditRequest
        const { error } = await run({ request, call, entry })
        expect(error).toBe('TypeError: "password" must be a string')
      }
})
