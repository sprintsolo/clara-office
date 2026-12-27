import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { SavedFile } from '../runtime/protocol'
import {
  deliverAgain,
  deliverInsteadOfDownloading,
  handOver,
  hasUndeliveredFile,
  holdDocuments,
} from '../runtime/saved-files'

let received: string[]
const file = (name: string, content: string, kind: SavedFile['kind'] = 'document') => ({
  kind,
  name,
  bytes: Buffer.from(content),
})

beforeEach(() => {
  received = []
  const contents = new Map<string, Blob>()
  vi.stubGlobal('document', {
    createElement: () => ({
      click(this: { href: string; download: string }) {
        void contents
          .get(this.href)!
          .text()
          .then((text) => received.push(`${this.download}: ${text}`))
      },
    }),
  })
  vi.spyOn(URL, 'createObjectURL').mockImplementation((blob) => {
    const url = `blob:${contents.size}`
    contents.set(url, blob as Blob)
    return url
  })
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
})
afterEach(() => {
  vi.runAllTimers()
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

test('a save in two steps hands over the last version once', async () => {
  const handOverHeldFiles = holdDocuments()
  await handOver(file('book.xlsx', 'without names'))
  await handOver(file('book.xlsx', 'with names'))
  expect(URL.createObjectURL).not.toHaveBeenCalled()
  await handOverHeldFiles()
  await handOverHeldFiles()
  await expect.poll(() => received).toEqual(['book.xlsx: with names'])
})

test('a save that ended late does not hand over the files of the next one', async () => {
  const first = holdDocuments()
  await first()
  const second = holdDocuments()
  await handOver(file('book.xlsx', 'second'))
  await first()
  expect(URL.createObjectURL).not.toHaveBeenCalled()
  await second()
  await handOver(file('other.csv', 'at once'))
  await expect.poll(() => received).toEqual(['book.xlsx: second', 'other.csv: at once'])
})

test('an export does not wait for the save that is running', async () => {
  const handOverHeldFiles = holdDocuments()
  await handOver(file('book.xlsx', 'held'))
  await handOver(file('table.csv', 'export', 'export'))
  await expect.poll(() => received).toEqual(['table.csv: export'])
  await handOverHeldFiles()
  await expect.poll(() => received).toEqual(['table.csv: export', 'book.xlsx: held'])
})

test('repeated saves revoke superseded URLs at once and clear the last one after the grace window', () => {
  const revoked: string[] = []
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation((url) => void revoked.push(url))

  handOver(file('doc.docx', 'first'))
  handOver(file('other.csv', 'separate'))
  expect(revoked).toEqual([])

  vi.advanceTimersByTime(1_000)
  handOver(file('doc.docx', 'second'))
  expect(revoked).toEqual(['blob:0'])

  vi.advanceTimersByTime(9_000)
  expect(revoked).toEqual(['blob:0', 'blob:1'])

  vi.advanceTimersByTime(1_000)
  expect(revoked).toEqual(['blob:0', 'blob:1', 'blob:2'])
})

test('a refused document waits to be offered again, and a newer one takes its place', async () => {
  const stored: string[] = []
  let isFull = true
  deliverInsteadOfDownloading(async (saved) => {
    expect(hasUndeliveredFile()).toBe(true)
    if (isFull) throw new Error('no room')
    if (saved.kind !== 'files') stored.push(new TextDecoder().decode(saved.bytes))
  })
  const save = async (content: string) => {
    const handOverHeldFiles = holdDocuments()
    await handOver(file('book.xlsx', content))
    await handOverHeldFiles()
  }
  await expect(save('first')).rejects.toThrow('no room')
  await expect(deliverAgain()).rejects.toThrow('no room')
  expect(hasUndeliveredFile()).toBe(true)
  await expect(save('second')).rejects.toThrow('no room')

  isFull = false
  await deliverAgain()
  expect(hasUndeliveredFile()).toBe(false)
  await deliverAgain()
  expect(stored).toEqual(['second'])

  isFull = true
  await expect(save('third')).rejects.toThrow('no room')
  isFull = false
  await handOver(file('book.xlsx', 'fourth'))
  await deliverAgain()
  expect(stored).toEqual(['second', 'fourth'])
})
