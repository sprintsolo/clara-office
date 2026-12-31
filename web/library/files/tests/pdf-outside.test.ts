import { afterEach, describe, expect, test } from 'vitest'
import type { Edit } from '../contract'
import { editingProcesses, edits, sample } from './library'
import { done, read } from './pdf-edits'
import { pdfOf, stream } from './pdfs'

const contract = sample('contract.pdf')

afterEach(() => expect(editingProcesses()).toEqual([]))

const setOutline = (...outline: object[]): Edit => ({ op: 'setOutline', outline })
const attach = (name: string, bytes: Uint8Array | string, more: object = {}): Edit => ({
  op: 'addAttachment',
  ...{ name, bytes, ...more },
})
const detach = (name: string): Edit => ({ op: 'removeAttachment', name })

describe('bookmarks', () => {
  test('are set in Korean and one under the other, and the rest is as it was', async () => {
    const before = await read(contract)
    const answer = done(
      await edits(
        contract,
        setOutline(
          {
            ...{ title: '제1조 목적', pageIndex: 0, top: 700.456 },
            children: [{ title: ' Part ', pageIndex: 1 }],
          },
          { title: '제2조', pageIndex: 2, top: null },
        ),
      ),
    )
    const after = await read(answer.bytes)
    expect(after.bookmarks).toEqual([
      {
        ...{ place: { bookmark: [0] }, title: '제1조 목적', target: { page: 0 } },
        top: expect.closeTo(700.46, 2),
        children: [
          { place: { bookmark: [0, 0] }, title: 'Part', target: { page: 1 }, children: [] },
        ],
      },
      { place: { bookmark: [1] }, title: '제2조', target: { page: 2 }, children: [] },
    ])
    expect({ ...after, bookmarks: [] }).toEqual({ ...before, bookmarks: [] })
    const none = done(await edits(answer.bytes, setOutline()))
    expect((await read(none.bytes)).bookmarks).toEqual([])
    expect(none.changes).toEqual([{ edit: 0, before: { bookmark: [0] }, after: null }])
  })

  const withBookmark = (entries: string) =>
    pdfOf(
      [{}],
      [
        '<< /First 101 0 R /Last 101 0 R /Count 1 >>',
        `<< /Title (Old) /Parent 100 0 R ${entries} >>`,
      ],
      '/Outlines 100 0 R',
    )

  test('keep their height when the caller passes on what `read` gives', async () => {
    for (const view of ['/XYZ 0 250 0', '/FitH 250', '/FitR 0 0 90 250']) {
      const content = await read(withBookmark(`/Dest [3 0 R ${view}]`))
      expect(content.bookmarks).toMatchObject([{ title: 'Old', target: { page: 0 }, top: 250 }])
    }
  })

  test('stay when one of them opens an address, which would be lost', async () => {
    const file = withBookmark('/A << /S /URI /URI (https://example.com) >>')
    expect(await edits(file, setOutline({ title: 'New', pageIndex: 0 }))).toMatchObject({
      ...{ status: 'failed', step: 'address', edit: 0 },
      reason: expect.stringContaining('"Old"'),
    })
  })

  test.each<[string, Edit[], object]>([
    [
      'to a page that is not there',
      [setOutline({ title: 'A', pageIndex: 0, children: [{ title: 'B', pageIndex: 99 }] })],
      { edit: 0, reason: expect.stringContaining('no page 99') },
    ],
    [
      'without a title',
      [setOutline({ title: ' ', pageIndex: 0 })],
      { edit: 0, reason: expect.stringContaining('outline[0].title') },
    ],
    [
      'twice',
      [setOutline(), setOutline({ title: 'A', pageIndex: 0 })],
      { edit: 1, earlierEdit: 0 },
    ],
  ])('are not set %s', async (_, list, answer) => {
    expect(await edits(contract, ...list)).toMatchObject({ status: 'failed', ...answer })
  })
})

describe('attached files', () => {
  const words = Buffer.from('붙임 문서')
  const source = pdfOf(
    [{}],
    [
      '<< /Names [(entry-1) 101 0 R] >>',
      '<< /Type /Filespec /F (old.txt) /UF (old.txt) /EF << /F 102 0 R >> >>',
      stream('Secret of the old file', '/Type /EmbeddedFile'),
    ],
    '/Names << /EmbeddedFiles 100 0 R >>',
  )

  test('are added and removed', async () => {
    const answer = done(
      await edits(
        source,
        attach('붙임.txt', words, { description: '설명' }),
        detach('old.txt'),
        attach('old.txt', `data:text/plain;base64,${words.toString('base64')}`),
      ),
    )
    const { attachments } = await read(answer.bytes)
    expect(attachments).toHaveLength(2)
    expect(attachments).toEqual(
      expect.arrayContaining([
        { place: { attachment: '붙임.txt' }, size: words.length, description: '설명' },
        { place: { attachment: 'old.txt' }, size: words.length },
      ]),
    )
    expect(answer.changes).toEqual([
      { edit: 0, before: null, after: { attachment: '붙임.txt' } },
      { edit: 1, before: { attachment: 'old.txt' }, after: null },
      { edit: 2, before: null, after: { attachment: 'old.txt' } },
    ])
  })

  test('are gone from the file with their content', async () => {
    const { bytes } = done(await edits(source, detach('old.txt')))
    expect((await read(bytes)).attachments).toEqual([])
    expect(Buffer.from(bytes).includes('EmbeddedFile ')).toBe(false)
    expect(bytes.length).toBeLessThan(source.length)
  })

  test.each<[string, Edit[], object]>([
    ['a name that is taken', [attach('old.txt', words)], { edit: 0, earlierEdit: null }],
    [
      'a name that an earlier edit takes',
      [attach('new.txt', words), attach('new.txt', words)],
      { edit: 1, earlierEdit: 0 },
    ],
    ['a name that is not there', [detach('nothing.txt')], { edit: 0 }],
  ])('are not changed with %s', async (_, list, answer) => {
    expect(await edits(source, ...list)).toMatchObject({
      status: 'failed',
      step: 'address',
      ...answer,
    })
  })
})
