import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import JSZip from '../runtime/stub/jszip-fast'
import { assertZipInflatesWithinLimits } from '../runtime/stub/zip-gate'

const SAMPLES = new URL('./samples/', import.meta.url)

describe('jszip-fast', () => {
  test('round-trips UTF-8, BOM, binary, base64, and UTC dates cleanly', async () => {
    const zip = new JSZip()
    const date = new Date(Date.UTC(2026, 11, 27, 14, 30, 10))
    const raw = new Uint8Array([1, 2, 3, 250, 255])
    const bomBytes = new Uint8Array([0xef, 0xbb, 0xbf, 0x3c, 0x61, 0x2f, 0x3e])
    zip.file('word/document.xml', '<w:document>안녕하세요</w:document>', { date })
    zip.file('word/bom.xml', bomBytes, { date })
    zip.file('word/media/pic.bin', raw, { date })
    zip.file('word/media/b64.bin', 'AQID+v8=', { base64: true, date })
    for (const [name, entry] of Object.entries(zip.files)) if (entry.dir) delete zip.files[name]

    raw[0] = 99

    const bytes = await zip.generateAsync({
      type: 'uint8array',
      compression: 'DEFLATE',
      compressionOptions: { level: 6 },
    })
    const loaded = await JSZip.loadAsync(bytes)

    expect(await loaded.file('word/document.xml')!.async('string')).toBe(
      '<w:document>안녕하세요</w:document>',
    )
    const bomText = await loaded.file('word/bom.xml')!.async('string')
    expect(bomText.charCodeAt(0)).toBe(0xfeff)
    expect(bomText.slice(1)).toBe('<a/>')
    expect([...(await loaded.file('word/media/pic.bin')!.async('uint8array'))]).toEqual([
      1, 2, 3, 250, 255,
    ])
    expect([...(await loaded.file('word/media/b64.bin')!.async('uint8array'))]).toEqual([
      1, 2, 3, 250, 255,
    ])
    expect(loaded.file('word/document.xml')!.date.toISOString()).toBe(date.toISOString())
  })

  test('edits one part of a sample docx while leaving every other part byte-for-byte unchanged', async () => {
    const source = new Uint8Array(readFileSync(new URL('long-text.docx', SAMPLES)))
    const loaded = await JSZip.loadAsync(source)
    const originalDocumentXml = await loaded.file('word/document.xml')!.async('string')
    const editedDocumentXml = originalDocumentXml.replace('</w:body>', '<w:p/></w:body>')
    expect(editedDocumentXml).not.toBe(originalDocumentXml)

    const untouched = new Map<string, Uint8Array>()
    const out = new JSZip()
    for (const [name, entry] of Object.entries(loaded.files)) {
      if (entry.dir) continue
      if (name === 'word/document.xml') {
        out.file(name, editedDocumentXml, { date: entry.date })
      } else {
        const content = await entry.async('uint8array')
        untouched.set(name, content)
        out.file(name, content, { date: entry.date })
      }
    }
    for (const [name, entry] of Object.entries(out.files)) if (entry.dir) delete out.files[name]

    const saved = await out.generateAsync({
      type: 'uint8array',
      compression: 'DEFLATE',
      compressionOptions: { level: 6 },
    })
    const reopened = await JSZip.loadAsync(saved)
    expect(await reopened.file('word/document.xml')!.async('string')).toBe(editedDocumentXml)
    for (const [name, bytes] of untouched) {
      expect(await reopened.file(name)!.async('uint8array'), name).toEqual(bytes)
    }

    loaded.file('word/document.xml', editedDocumentXml, { createFolders: false })
    const savedInPlace = await loaded.generateAsync({
      type: 'uint8array',
      compression: 'DEFLATE',
      compressionOptions: { level: 6 },
    })
    const reopenedInPlace = await JSZip.loadAsync(savedInPlace)
    expect(await reopenedInPlace.file('word/document.xml')!.async('string')).toBe(editedDocumentXml)
    for (const [name, bytes] of untouched) {
      expect(await reopenedInPlace.file(name)!.async('uint8array'), name).toEqual(bytes)
    }
  })

  test('falls back cleanly when entry dates fall outside the DOS 1980-2099 range or are invalid', async () => {
    for (const date of [
      new Date(Date.UTC(1979, 10, 30, 0, 0, 0)),
      new Date(Date.UTC(2108, 0, 1, 0, 0, 0)),
      new Date(Number.NaN),
    ]) {
      const zip = new JSZip()
      zip.file('word/document.xml', '<w:document/>', { date, createFolders: false })
      const saved = await zip.generateAsync({
        type: 'uint8array',
        compression: 'DEFLATE',
        compressionOptions: { level: 6 },
      })
      const reopened = await JSZip.loadAsync(saved)
      expect(await reopened.file('word/document.xml')!.async('string')).toBe('<w:document/>')
    }
  })

  test('preserves CRC32 failure checks when checkCRC32 is requested', async () => {
    const zip = new JSZip()
    zip.file('a.txt', 'hello world')
    const bytes = await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' })
    const corrupted = bytes.slice()
    const view = new DataView(corrupted.buffer)
    let cdOffset = -1
    for (let i = corrupted.length - 4; i >= 0; i--) {
      if (view.getUint32(i, true) === 0x02014b50) {
        cdOffset = i
        break
      }
    }
    expect(cdOffset).toBeGreaterThan(-1)
    corrupted[cdOffset + 16] = (corrupted[cdOffset + 16]! ^ 0xff) & 0xff
    await expect(JSZip.loadAsync(corrupted, { checkCRC32: true })).rejects.toThrow(/Corrupted zip/)
  })

  test('returns defensive copies from async(uint8array)', async () => {
    const zip = new JSZip()
    zip.file('a.bin', new Uint8Array([10, 20, 30]))
    const first = await zip.file('a.bin')!.async('uint8array')
    first[0] = 99
    const second = await zip.file('a.bin')!.async('uint8array')
    expect([...second]).toEqual([10, 20, 30])
  })

  test('caches string entries cleanly across repeated reads and binary overwrites', async () => {
    const zip = new JSZip()
    zip.file('word/document.xml', '<w:document>첫 번째</w:document>')
    expect(await zip.file('word/document.xml')!.async('string')).toBe(
      '<w:document>첫 번째</w:document>',
    )
    expect(await zip.file('word/document.xml')!.async('string')).toBe(
      '<w:document>첫 번째</w:document>',
    )
    const encoded = await zip.file('word/document.xml')!.async('uint8array')
    expect(new TextDecoder().decode(encoded)).toBe('<w:document>첫 번째</w:document>')

    zip.file('word/document.xml', new TextEncoder().encode('<w:document>두 번째</w:document>'))
    expect(await zip.file('word/document.xml')!.async('string')).toBe(
      '<w:document>두 번째</w:document>',
    )

    const bytes = await zip.generateAsync({
      type: 'uint8array',
      compression: 'DEFLATE',
      compressionOptions: { level: 6 },
    })
    const loaded = await JSZip.loadAsync(bytes)
    expect(await loaded.file('word/document.xml')!.async('string')).toBe(
      '<w:document>두 번째</w:document>',
    )
    expect(await loaded.file('word/document.xml')!.async('string')).toBe(
      '<w:document>두 번째</w:document>',
    )
  })

  test('produces valid CRC32, UTF-8 names, STORE/DEFLATE mix, and UTC dates on large native-deflated zips', async () => {
    const zip = new JSZip()
    const date = new Date(Date.UTC(2026, 6, 15, 9, 45, 22))
    const largeXml = `<w:document>${'<w:p><w:r><w:t>Hello 안녕하세요</w:t></w:r></w:p>'.repeat(3000)}</w:document>`
    const stored = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8])
    zip.file('word/document.xml', largeXml, { date, createFolders: false })
    zip.file('word/한글.xml', '<w:part/>', { date, createFolders: false })
    zip.file('word/media/raw.bin', stored, { date, compression: 'STORE', createFolders: false })

    const bytes = (await zip.generateAsync({
      type: 'uint8array',
      compression: 'DEFLATE',
      compressionOptions: { level: 6 },
    })) as Uint8Array
    await assertZipInflatesWithinLimits(bytes)

    const checked = await JSZip.loadAsync(bytes, { checkCRC32: true })
    expect(await checked.file('word/document.xml')!.async('string')).toBe(largeXml)
    expect(await checked.file('word/한글.xml')!.async('string')).toBe('<w:part/>')
    expect([...(await checked.file('word/media/raw.bin')!.async('uint8array'))]).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8,
    ])
    expect(checked.file('word/document.xml')!.date.toISOString()).toBe(date.toISOString())

    await assertZipInflatesWithinLimits(bytes)
    const fastLoaded = await JSZip.loadAsync(bytes)
    const entry = fastLoaded.file('word/document.xml') as unknown as { _data?: unknown }
    entry._data = undefined
    expect(await fastLoaded.file('word/document.xml')!.async('string')).toBe(largeXml)
  })

  test('falls back cleanly for directory entries and arraybuffer output', async () => {
    const zip = new JSZip()
    zip.file('nested/a.txt', 'ok')
    const ab = await zip.generateAsync({ type: 'arraybuffer', compression: 'DEFLATE' })
    expect(ab).toBeInstanceOf(ArrayBuffer)
    const loaded = await JSZip.loadAsync(ab)
    expect(await loaded.file('nested/a.txt')!.async('string')).toBe('ok')
  })
})
