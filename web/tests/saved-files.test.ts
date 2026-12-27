import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { handOver, holdSavedFiles } from '../runtime/saved-files'

let received: string[]
const file = (name: string, content: string) => ({ name, bytes: Buffer.from(content) })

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
  const handOverHeldFiles = holdSavedFiles()
  handOver(file('book.xlsx', 'without names'))
  handOver(file('book.xlsx', 'with names'))
  expect(URL.createObjectURL).not.toHaveBeenCalled()
  handOverHeldFiles()
  handOverHeldFiles()
  await expect.poll(() => received).toEqual(['book.xlsx: with names'])
})

test('a save that ended late does not hand over the files of the next one', async () => {
  const first = holdSavedFiles()
  first()
  const second = holdSavedFiles()
  handOver(file('book.xlsx', 'second'))
  first()
  expect(URL.createObjectURL).not.toHaveBeenCalled()
  second()
  handOver(file('other.csv', 'at once'))
  await expect.poll(() => received).toEqual(['book.xlsx: second', 'other.csv: at once'])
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
