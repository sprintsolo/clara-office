import { readFileSync } from 'node:fs'
import JSZip from 'jszip-real'
import { describe, expect, test } from 'vitest'
import { assertZipInflatesWithinLimits, DEFAULT_ZIP_LIMITS } from '../runtime/stub/zip-gate'

const KB = 1024
const MB = 1024 * KB
const LIMITS = { maxParts: 100, maxPartBytes: 2 * MB, maxTotalBytes: 8 * MB } as const
const NAME = 'word/document.xml'
const SAMPLES = new URL('./samples/', import.meta.url)

async function onePart(
  realBytes: number,
  declares: number,
  opts?: { method?: 'store'; name?: string },
): Promise<Buffer> {
  const zip = new JSZip()
  const name = opts?.name ?? NAME
  if (opts?.method === 'store') {
    zip.file(name, Buffer.alloc(realBytes), { compression: 'STORE' })
  } else {
    zip.file(name, Buffer.alloc(realBytes), { compression: 'DEFLATE' })
  }
  const bytes = (await zip.generateAsync({ type: 'nodebuffer' })) as Buffer
  const centralName = bytes.lastIndexOf(Buffer.from(name))
  bytes.writeUInt32LE(declares, centralName - 46 + 24)
  return bytes
}

describe('zip-gate stub', () => {
  test('accepts real Word sample documents', async () => {
    for (const sample of ['reviewed.docx', 'long-text.docx', 'long.docx']) {
      const bytes = new Uint8Array(readFileSync(new URL(sample, SAMPLES)))
      await expect(
        assertZipInflatesWithinLimits(bytes, DEFAULT_ZIP_LIMITS),
      ).resolves.toBeUndefined()
    }
  })

  test('refuses a part that declares less than it inflates to with bounded memory', async () => {
    const archive = await onePart(1024 * KB, 300)
    const before = process.memoryUsage().rss
    await expect(assertZipInflatesWithinLimits(archive, LIMITS)).rejects.toThrow(
      new RegExp(
        `part ${NAME.replace(/\//g, '\\/')} declares 300 uncompressed bytes but inflates past that`,
      ),
    )
    expect(process.memoryUsage().rss - before).toBeLessThan(16 * MB)
  })

  test('accepts honest deflated, empty deflated, and stored parts', async () => {
    await expect(
      assertZipInflatesWithinLimits(await onePart(300, 300), LIMITS),
    ).resolves.toBeUndefined()
    await expect(
      assertZipInflatesWithinLimits(await onePart(0, 0), LIMITS),
    ).resolves.toBeUndefined()
    await expect(
      assertZipInflatesWithinLimits(
        await onePart(64 * KB, 64 * KB, { method: 'store', name: 'word/media/image1.png' }),
        LIMITS,
      ),
    ).resolves.toBeUndefined()
  })

  test('rejects stored lies, oversized declarations, and excess verified totals', async () => {
    await expect(
      assertZipInflatesWithinLimits(await onePart(64 * KB, 300, { method: 'store' }), LIMITS),
    ).rejects.toThrow(/inflates past that/)

    await expect(
      assertZipInflatesWithinLimits(await onePart(300, LIMITS.maxPartBytes + 1), LIMITS),
    ).rejects.toThrow(/limit 2097152/)

    const zip = new JSZip()
    zip.file('a.bin', Buffer.alloc(3 * MB), { compression: 'STORE' })
    zip.file('b.bin', Buffer.alloc(3 * MB), { compression: 'STORE' })
    const bytes = (await zip.generateAsync({ type: 'nodebuffer' })) as Buffer
    await expect(
      assertZipInflatesWithinLimits(new Uint8Array(bytes), {
        ...LIMITS,
        maxPartBytes: 4 * MB,
        maxTotalBytes: 5 * MB,
      }),
    ).rejects.toThrow(/total uncompressed size/)
  })

  test('rejects corrupt deflate streams, truncated entries, encrypted entries, and non-zips', async () => {
    const good = await onePart(300, 300)
    const centralOfPart = good.lastIndexOf(Buffer.from(NAME)) - 46
    const localOffset = good.readUInt32LE(centralOfPart + 42)
    const dataStart =
      localOffset + 30 + good.readUInt16LE(localOffset + 26) + good.readUInt16LE(localOffset + 28)

    const corrupt = Buffer.from(good)
    corrupt[dataStart] = 0xff
    corrupt[dataStart + 1] = 0xff
    await expect(assertZipInflatesWithinLimits(corrupt, LIMITS)).rejects.toThrow(
      /cannot be inflated/,
    )

    const emptyDeflate = Buffer.from(good)
    emptyDeflate.writeUInt32LE(0, centralOfPart + 20)
    await expect(assertZipInflatesWithinLimits(emptyDeflate, LIMITS)).rejects.toThrow(
      /cannot be inflated/,
    )

    const oversized = Buffer.from(good)
    oversized.writeUInt32LE(0xffffff00, centralOfPart + 20)
    await expect(assertZipInflatesWithinLimits(oversized, LIMITS)).rejects.toThrow(
      /outside the .*-byte archive/,
    )

    const encrypted = Buffer.from(good)
    encrypted.writeUInt16LE(0x1, centralOfPart + 8)
    await expect(assertZipInflatesWithinLimits(encrypted, LIMITS)).rejects.toThrow(/encrypted/)

    await expect(assertZipInflatesWithinLimits(Buffer.from('not a zip'), LIMITS)).rejects.toThrow(
      /end of central directory/,
    )
  })
})
