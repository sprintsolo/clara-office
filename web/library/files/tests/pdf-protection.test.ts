import { afterEach, beforeAll, describe, expect, test } from 'vitest'
import { readWith, REFUSED } from '../../../tests/locked-pdfs'
import type { Edit } from '../contract'
import { answerTo, bytesOf, editingProcesses, edits, sample } from './library'
import { done, note, read, setMetadata } from './pdf-edits'

const contract = sample('contract.pdf')
const protect = (more: object = {}): Edit => ({
  ...{ op: 'setProtection', userPassword: '열기 암호', ownerPassword: 'owner' },
  ...more,
})
const REMOVE: Edit = { op: 'removeProtection' }
const withPassword = (source: Uint8Array, password: string, ...list: Edit[]) =>
  answerTo({ request: { source, password, edits: list } })

afterEach(() => expect(editingProcesses()).toEqual([]))

describe('a file gets a password', () => {
  test('and says what the one that opens it permits', async () => {
    const permissions = { copying: false, modifying: false }
    const locked = bytesOf(await edits(contract, protect({ permissions })))
    expect(await readWith(locked)).toBe(REFUSED)
    expect(await readWith(locked, 'other')).toBe(REFUSED)
    expect((await read(locked, '열기 암호')).allowed).toEqual({
      ...{ change: false, annotate: true, copy: false, print: true },
    })
    expect((await read(locked, 'owner')).allowed).toEqual({
      ...{ change: true, annotate: true, copy: true, print: true },
    })
  })

  test('together with other edits, and says the rest as before', async () => {
    const answer = done(await edits(contract, setMetadata({ title: 'New' }), protect(), note('x')))
    const [before, after] = [await read(contract), await read(answer.bytes, 'owner')]
    expect(after.properties.title).toBe('New')
    expect(after.pages.map(({ lines }) => lines)).toEqual(before.pages.map(({ lines }) => lines))
    expect(after.bookmarks).toEqual(before.bookmarks)
  })

  test('and permits what is not said', async () => {
    const permissions = { copying: false, printing: undefined }
    const locked = bytesOf(await edits(contract, protect({ permissions })))
    expect((await read(locked, '열기 암호')).allowed).toMatchObject({ copy: false, print: true })
  })

  test('with one password for both', async () => {
    const locked = bytesOf(await edits(contract, { op: 'setProtection', userPassword: 'open' }))
    expect((await read(locked, 'open')).allowed.change).toBe(true)
  })

  test.each<[string, object, reason: string]>([
    ['empty', { userPassword: '' }, 'is empty'],
    ['with an empty one of the owner', { ownerPassword: '' }, '"ownerPassword" is empty'],
    ['longer than a PDF counts', { userPassword: '가'.repeat(43) }, '127 bytes'],
    ['with letters in parts', { userPassword: '암호'.normalize('NFD') }, 'NFD'],
    ['with letters of full width', { userPassword: 'ｐａｓｓ' }, 'full width'],
    ['with a letter that is not seen', { userPassword: 'pass\u200d' }, 'not seen'],
    ['with a mark that is not seen', { userPassword: 'pass\u034f' }, 'not seen'],
    ['with an end of a line of its own', { userPassword: 'pass\u2028' }, 'not seen'],
    ['with a line end', { userPassword: 'pass\n' }, 'not seen'],
  ])('but not one that is %s', async (_, given, reason) => {
    const answer = await edits(contract, protect(given))
    expect(answer).toMatchObject({ status: 'failed', edit: 0 })
    expect(answer).toMatchObject({ reason: expect.stringContaining(reason) })
    const [password] = Object.values(given) as string[]
    if (password) expect(JSON.stringify(answer)).not.toContain(password)
  })

  test('of the longest kind, and not limits that the only password lifts', async () => {
    const longest = '가'.repeat(42) + 'x'
    const locked = bytesOf(await edits(contract, protect({ userPassword: longest })))
    expect(await readWith(locked, longest)).toMatchObject({ pages: 4 })
    expect(
      await edits(contract, {
        ...{ op: 'setProtection', userPassword: 'open' },
        permissions: { printing: false },
      }),
    ).toMatchObject({ status: 'failed', reason: expect.stringContaining('"ownerPassword"') })
  })
})

describe('the password of a file', () => {
  let locked: Uint8Array
  beforeAll(async () => {
    locked = bytesOf(await edits(contract, protect({ permissions: { copying: false } })))
  })

  test('is changed by its owner', async () => {
    const bytes = bytesOf(
      await withPassword(locked, 'owner', protect({ userPassword: 'new', ownerPassword: 'o2' })),
    )
    expect(await readWith(bytes, '열기 암호')).toBe(REFUSED)
    expect(await readWith(bytes, 'owner')).toBe(REFUSED)
    expect(await readWith(bytes, 'new')).toMatchObject({ pages: 4 })
    expect((await read(bytes, 'new')).allowed.copy).toBe(true)
  })

  test('is removed by its owner', async () => {
    const bytes = bytesOf(await withPassword(locked, 'owner', REMOVE))
    expect((await read(bytes)).allowed.copy).toBe(true)
  })

  test.each([protect(), REMOVE])('is not touched by a reader: $op', async (edit) => {
    expect(await withPassword(locked, '열기 암호', edit)).toEqual({
      status: 'locked',
      password: 'owner',
      reason: expect.stringContaining('Only the owner'),
    })
  })

  test('is not there to be removed, or is set twice', async () => {
    expect(await edits(contract, REMOVE)).toMatchObject({
      status: 'failed',
      reason: expect.stringContaining('no password'),
    })
    expect(await edits(contract, protect(), protect())).toMatchObject({
      ...{ status: 'failed', edit: 1, earlierEdit: 0 },
    })
  })

  test.each<Edit>([
    { op: 'mergePages', perSheet: 2 },
    { op: 'splitPages', perPage: 2 },
    { op: 'setPageSize', size: 'A5' },
    { op: 'cropPages', rect: [0, 0, 300, 300], pages: [0] },
  ])('is on the new file of $op', async (edit) => {
    const bytes = bytesOf(await withPassword(locked, 'owner', edit))
    expect(await readWith(bytes)).toBe(REFUSED)
    expect((await read(bytes, '열기 암호')).allowed.copy).toBe(false)
  })
})
