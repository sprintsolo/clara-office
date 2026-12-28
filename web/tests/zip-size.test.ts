import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { strToU8, zipSync } from 'fflate'
import { describe, expect, test } from 'vitest'
import { zipUncompressedBytes } from '../runtime/zip-size'

const sample = (name: string) =>
  new Uint8Array(readFileSync(fileURLToPath(new URL(`./samples/${name}`, import.meta.url))))

describe('zipUncompressedBytes', () => {
  test('reads exact uncompressed totals for small and large Word samples', () => {
    const reviewed = zipUncompressedBytes(sample('reviewed.docx'), 64 * 1024)
    expect(reviewed).toBeGreaterThan(0)
    expect(reviewed!).toBeLessThanOrEqual(64 * 1024)

    const longText = zipUncompressedBytes(sample('long-text.docx'), 64 * 1024)
    expect(longText).not.toBeNull()
    expect(longText!).toBeGreaterThan(64 * 1024)

    const longRich = zipUncompressedBytes(sample('long.docx'), 64 * 1024)
    expect(longRich).not.toBeNull()
    expect(longRich!).toBeGreaterThan(64 * 1024)
  })

  test('handles subarray views and archive comments', () => {
    const archive = zipSync({
      'a.txt': strToU8('hello'),
      'b.txt': strToU8('world!'),
    })
    const comment = strToU8('archive comment')
    const withComment = new Uint8Array(archive.byteLength + comment.byteLength)
    withComment.set(archive, 0)
    withComment.set(comment, archive.byteLength)
    const view = new DataView(withComment.buffer)
    view.setUint16(archive.byteLength - 2, comment.byteLength, true)

    const padded = new Uint8Array(withComment.byteLength + 17)
    padded.set(withComment, 9)
    const slice = padded.subarray(9, 9 + withComment.byteLength)

    expect(zipUncompressedBytes(slice, 64 * 1024)).toBe(11)
  })

  test('returns null for non-ZIP, truncated, oversized compressed, and ZIP64 archives', () => {
    expect(zipUncompressedBytes(new Uint8Array(10))).toBeNull()
    expect(zipUncompressedBytes(strToU8('not a zip file at all 0123456789'))).toBeNull()

    const archive = zipSync({ 'a.txt': strToU8('x'.repeat(200)) })
    expect(zipUncompressedBytes(archive, archive.byteLength - 1)).toBeNull()
    expect(zipUncompressedBytes(archive.subarray(0, archive.byteLength - 5), 64 * 1024)).toBeNull()

    const zip64 = archive.slice()
    const view = new DataView(zip64.buffer)
    view.setUint16(zip64.byteLength - 12, 0xffff, true)
    expect(zipUncompressedBytes(zip64, 64 * 1024)).toBeNull()
  })
})
