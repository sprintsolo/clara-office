import { randomBytes } from 'node:crypto'
import { crc32, deflateSync } from 'node:zlib'
import { expect, test, type Page } from '@playwright/test'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { contents, open, sample, sendMenuCommand } from './editor'
import { lookWhenStill } from './menu'

const INCH = 914400

function patternPng(w: number, h: number): Buffer {
  const chunk = (type: string, data: Buffer): Buffer => {
    const body = Buffer.concat([Buffer.from(type, 'latin1'), data])
    const out = Buffer.alloc(body.length + 8)
    out.writeUInt32BE(data.length, 0)
    body.copy(out, 4)
    out.writeUInt32BE(crc32(body), body.length + 4)
    return out
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(w, 0)
  ihdr.writeUInt32BE(h, 4)
  ihdr[8] = 8
  ihdr[9] = 2
  const raw = randomBytes(h * (1 + w * 3))
  for (let y = 0; y < h; y++) raw[y * (1 + w * 3)] = 0
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

function patternBmp(w: number, h: number): Buffer {
  const rowSize = Math.ceil((w * 3) / 4) * 4
  const out = Buffer.alloc(54 + rowSize * h)
  out.write('BM', 0, 'ascii')
  out.writeUInt32LE(out.length, 2)
  out.writeUInt32LE(54, 10)
  out.writeUInt32LE(40, 14)
  out.writeInt32LE(w, 18)
  out.writeInt32LE(h, 22)
  out.writeUInt16LE(1, 26)
  out.writeUInt16LE(24, 28)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const o = 54 + y * rowSize + x * 3
      out[o] = (x * 3) & 255
      out[o + 1] = (y * 5) & 255
      out[o + 2] = ((x + y) * 7) & 255
    }
  }
  return out
}

function uncompressedRgbTiff(w: number, h: number): Buffer {
  const pixelBytes = w * h * 3
  const ifdOffset = 8
  const entries = 9
  const extraOffset = ifdOffset + 2 + entries * 12 + 4
  const bpsOffset = extraOffset
  const pixelOffset = bpsOffset + 6
  const out = Buffer.alloc(pixelOffset + pixelBytes)
  // Little-endian TIFF header: II, 42, ifdOffset
  out.write('II', 0, 'ascii')
  out.writeUInt16LE(42, 2)
  out.writeUInt32LE(ifdOffset, 4)
  out.writeUInt16LE(entries, ifdOffset)
  let pos = ifdOffset + 2
  const tag = (id: number, type: number, count: number, value: number) => {
    out.writeUInt16LE(id, pos)
    out.writeUInt16LE(type, pos + 2)
    out.writeUInt32LE(count, pos + 4)
    out.writeUInt32LE(value, pos + 8)
    pos += 12
  }
  tag(256, 4, 1, w) // ImageWidth
  tag(257, 4, 1, h) // ImageLength
  tag(258, 3, 3, bpsOffset) // BitsPerSample = 8,8,8
  tag(259, 3, 1, 1) // Compression = none
  tag(262, 3, 1, 2) // PhotometricInterpretation = RGB
  tag(273, 4, 1, pixelOffset) // StripOffsets
  tag(277, 3, 1, 3) // SamplesPerPixel = 3
  tag(278, 4, 1, h) // RowsPerStrip
  tag(279, 4, 1, pixelBytes) // StripByteCounts
  out.writeUInt32LE(0, pos) // next IFD = 0
  out.writeUInt16LE(8, bpsOffset)
  out.writeUInt16LE(8, bpsOffset + 2)
  out.writeUInt16LE(8, bpsOffset + 4)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const o = pixelOffset + (y * w + x) * 3
      out[o] = (x * 2) & 255
      out[o + 1] = (y * 3) & 255
      out[o + 2] = 160
    }
  }
  return out
}

function solidGif(w: number, h: number, frames = 1): Buffer {
  // Minimal valid LZW GIF with 2-color table (red, blue) and uncompressed LZW blocks.
  const minCodeSize = 2
  const clear = 4
  const eoi = 5
  const bits: number[] = []
  const pushBits = (val: number, width: number) => {
    for (let i = 0; i < width; i++) bits.push((val >> i) & 1)
  }
  const pixels = w * h
  // Emit clear every 2 codes to stay at 3-bit code width without building a table.
  pushBits(clear, 3)
  for (let i = 0; i < pixels; i++) {
    pushBits(i % 2, 3)
    if ((i + 1) % 2 === 0) pushBits(clear, 3)
  }
  pushBits(eoi, 3)
  const lzwBytes: number[] = []
  for (let i = 0; i < bits.length; i += 8) {
    let b = 0
    for (let j = 0; j < 8 && i + j < bits.length; j++) b |= bits[i + j]! << j
    lzwBytes.push(b)
  }
  const subBlocks: Buffer[] = []
  for (let i = 0; i < lzwBytes.length; i += 255) {
    const slice = lzwBytes.slice(i, i + 255)
    subBlocks.push(Buffer.from([slice.length, ...slice]))
  }
  subBlocks.push(Buffer.from([0]))
  const frameHeader = Buffer.alloc(10)
  frameHeader[0] = 0x2c
  frameHeader.writeUInt16LE(w, 5)
  frameHeader.writeUInt16LE(h, 7)
  const frameData = Buffer.concat([frameHeader, Buffer.from([minCodeSize]), ...subBlocks])
  const header = Buffer.alloc(13 + 12)
  header.write('GIF89a', 0, 'ascii')
  header.writeUInt16LE(w, 6)
  header.writeUInt16LE(h, 8)
  header[10] = 0x81 // GCT with 4 colors
  header.set([220, 40, 40, 40, 80, 220, 40, 200, 40, 0, 0, 0], 13)
  const parts: Buffer[] = [header]
  for (let f = 0; f < frames; f++) parts.push(frameData)
  parts.push(Buffer.from([0x3b]))
  return Buffer.concat(parts)
}

function buildDocxWithMedia(
  media: Record<string, { bytes: Uint8Array; contentType: string }>,
): Buffer {
  const names = Object.keys(media)
  const exts = new Map<string, string>()
  for (const [name, { contentType }] of Object.entries(media)) {
    const ext = name.split('.').pop()!.toLowerCase()
    exts.set(ext, contentType)
  }
  const contentTypes =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Default Extension="xml" ContentType="application/xml"/>' +
    [...exts.entries()]
      .map(([ext, ct]) => `<Default Extension="${ext}" ContentType="${ct}"/>`)
      .join('') +
    '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
    '</Types>'
  const rootRels =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
    '</Relationships>'
  const docRels =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    names
      .map(
        (name, i) =>
          `<Relationship Id="rIdPic${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/${name}"/>`,
      )
      .join('') +
    '</Relationships>'
  const cx = 2 * INCH
  const cy = Math.round(1.5 * INCH)
  const pics = names
    .map(
      (name, i) =>
        `<w:p><w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0">` +
        `<wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${i + 1}" name="${name}"/>` +
        `<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">` +
        `<a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">` +
        `<pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">` +
        `<pic:nvPicPr><pic:cNvPr id="${i + 1}" name="${name}"/><pic:cNvPicPr/></pic:nvPicPr>` +
        `<pic:blipFill><a:blip r:embed="rIdPic${i + 1}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>` +
        `<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm>` +
        `<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>` +
        `</pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`,
    )
    .join('')
  const docXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" ' +
    'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" ' +
    'xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing">' +
    `<w:body><w:p><w:r><w:t>Media test document</w:t></w:r></w:p>${pics}` +
    '<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/></w:sectPr>' +
    '</w:body></w:document>'
  const files: Record<string, Uint8Array> = {
    '[Content_Types].xml': strToU8(contentTypes),
    '_rels/.rels': strToU8(rootRels),
    'word/_rels/document.xml.rels': strToU8(docRels),
    'word/document.xml': strToU8(docXml),
  }
  for (const [name, { bytes }] of Object.entries(media)) {
    files[`word/media/${name}`] = bytes
  }
  return Buffer.from(zipSync(files))
}

async function openSlidesDeck(page: Page, bytes: Uint8Array, language = 'en') {
  const problems = await open(page, 'slides', 'media.pptx', Buffer.from(bytes), '', language)
  await expect(page.locator('.thumb').first()).toBeVisible({ timeout: 30_000 })
  await lookWhenStill(page)
  return problems
}

test('PowerPoint: Compress Pictures shrinks file, preserves non-media parts, and names unreadable formats', async ({
  page,
}) => {
  const parts = unzipSync(sample('plan.pptx'))
  const bigPng = patternPng(1200, 900)
  // Add a large compressible PNG and an unreadable HEIC file misnamed as .jpg on slide 1.
  const fakeHeic = Buffer.from([
    0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 0x68, 0x65, 0x69, 0x63, 0, 0, 0, 0, 0x6d, 0x69, 0x66, 0x31,
    0x68, 0x65, 0x69, 0x63,
  ])
  parts['ppt/media/image98.png'] = new Uint8Array(bigPng)
  parts['ppt/media/image99.jpg'] = new Uint8Array(fakeHeic)
  parts['ppt/slides/_rels/slide1.xml.rels'] = strToU8(
    strFromU8(parts['ppt/slides/_rels/slide1.xml.rels']!).replace(
      '</Relationships>',
      '<Relationship Id="rIdGood" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/image98.png"/>' +
        '<Relationship Id="rIdBad" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/image99.jpg"/></Relationships>',
    ),
  )
  parts['ppt/slides/slide1.xml'] = strToU8(
    strFromU8(parts['ppt/slides/slide1.xml']!).replace(
      '</p:spTree>',
      '<p:pic><p:nvPicPr><p:cNvPr id="98" name="Big Picture"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr>' +
        '<p:blipFill><a:blip r:embed="rIdGood"/><a:stretch><a:fillRect/></a:stretch></p:blipFill>' +
        `<p:spPr><a:xfrm><a:off x="${INCH}" y="${INCH}"/><a:ext cx="${3 * INCH}" cy="${2.25 * INCH}"/></a:xfrm>` +
        '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>' +
        '<p:pic><p:nvPicPr><p:cNvPr id="99" name="Bad Picture"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr>' +
        '<p:blipFill><a:blip r:embed="rIdBad"/><a:stretch><a:fillRect/></a:stretch></p:blipFill>' +
        `<p:spPr><a:xfrm><a:off x="${5 * INCH}" y="${INCH}"/><a:ext cx="${2 * INCH}" cy="${2 * INCH}"/></a:xfrm>` +
        '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic></p:spTree>',
    ),
  )
  const inputPptx = Buffer.from(zipSync(parts))

  const codecRequests: string[] = []
  page.on('request', (req) => {
    if (req.url().includes('image-codec')) codecRequests.push(req.url())
  })
  const problems = await openSlidesDeck(page, inputPptx, 'en')
  expect(codecRequests).toEqual([])
  const compressed = await page.evaluate(() =>
    (
      window as unknown as {
        slidesApi: {
          compressPictures(op: {
            slideIndex: number
            ppi: number
            deleteCropped: boolean
          }): Promise<{ changed: number; savedBytes: number } | null>
        }
      }
    ).slidesApi.compressPictures({ slideIndex: 0, ppi: 96, deleteCropped: true }),
  )
  expect(codecRequests).toHaveLength(1)
  expect(compressed?.changed).toBe(1)
  expect(compressed!.savedBytes).toBeGreaterThan(500_000)

  // The unreadable format is named in a dialog.
  const dialog = page.locator('dialog.co-dialog')
  await expect(dialog).toBeVisible({ timeout: 10_000 })
  await expect(dialog).toContainText('HEIC')
  await dialog.getByRole('button', { name: 'OK' }).click()
  await expect(dialog).toHaveCount(0)

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.evaluate(() =>
      (window as unknown as { slidesApi: { save(): Promise<unknown> } }).slidesApi.save(),
    ),
  ])
  const savedBuf = await contents(download)
  expect(savedBuf.length).toBeLessThan(inputPptx.length / 2)

  const afterParts = unzipSync(savedBuf)
  // Unreadable HEIC picture stays byte-for-byte identical.
  expect(Buffer.from(afterParts['ppt/media/image99.jpg']!).equals(fakeHeic)).toBe(true)
  // Non-media presentation.xml is preserved.
  expect(strFromU8(afterParts['ppt/presentation.xml']!)).toBe(
    strFromU8(parts['ppt/presentation.xml']!),
  )
  expect(problems).toEqual([])
})

test('Word: Reduce File Size handles PNG, JPEG, BMP, GIF, WebP and TIFF, leaves animated GIF alone, and names unreadable formats', async ({
  page,
}) => {
  // Generate real JPEG and lossy WebP bytes in the browser first.
  await page.goto('/docs.html?lang=en')
  const { jpeg, webp } = await page.evaluate(async () => {
    const make = async (type: string) => {
      const canvas = new OffscreenCanvas(800, 600)
      const ctx = canvas.getContext('2d', { alpha: false })!
      const img = ctx.createImageData(800, 600)
      let s = 17
      for (let i = 0; i < img.data.length; i++) {
        s = (s * 1103515245 + 12345) & 0x7fffffff
        img.data[i] = i % 4 === 3 ? 255 : (s >> 8) & 255
      }
      ctx.putImageData(img, 0, 0)
      const blob = await canvas.convertToBlob({ type, quality: 0.95 })
      return Array.from(new Uint8Array(await blob.arrayBuffer()))
    }
    return { jpeg: await make('image/jpeg'), webp: await make('image/webp') }
  })

  const animatedGif = solidGif(16, 16, 2)
  const fakeEmf = Buffer.concat([
    Buffer.from([0x01, 0x00, 0x00, 0x00]),
    Buffer.alloc(36),
    Buffer.from(' EMF', 'ascii'),
    Buffer.alloc(16),
  ])
  const inputDocx = buildDocxWithMedia({
    'pic1.png': { bytes: patternPng(800, 600), contentType: 'image/png' },
    'pic2.jpg': { bytes: Buffer.from(jpeg), contentType: 'image/jpeg' },
    'pic3.bmp': { bytes: patternBmp(800, 600), contentType: 'image/bmp' },
    'pic4.gif': { bytes: solidGif(400, 300, 1), contentType: 'image/gif' },
    'pic5.webp': { bytes: Buffer.from(webp), contentType: 'image/webp' },
    'pic6.tiff': { bytes: uncompressedRgbTiff(400, 300), contentType: 'image/tiff' },
    'anim.gif': { bytes: animatedGif, contentType: 'image/gif' },
    'vector.emf': { bytes: fakeEmf, contentType: 'image/x-emf' },
  })

  const problems = await open(page, 'docs', 'formats.docx', Buffer.from(inputDocx), '', 'en')
  await expect(page.getByText('Media test document')).toBeVisible({ timeout: 30_000 })

  await sendMenuCommand(page, 'file-reduce-size')
  const dialog = page.locator('.reduce-size-dialog')
  await expect(dialog).toBeVisible({ timeout: 15_000 })
  await dialog.getByLabel(/96 ppi/).check()

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    dialog.getByRole('button', { name: 'Reduce and Save' }).click(),
  ])
  const status = dialog.locator('.reduce-size-result')
  await expect(status).toHaveAttribute('data-status', 'done', { timeout: 30_000 })
  await expect(status).toContainText('6 of 8 pictures')
  // Unreadable EMF format is explicitly named in the status message.
  await expect(status).toContainText('EMF')

  const savedBuf = await contents(download)
  expect(savedBuf.length).toBeLessThan(inputDocx.length / 2)

  const after = unzipSync(savedBuf)
  const mediaNames = Object.keys(after)
    .filter((n) => n.startsWith('word/media/'))
    .sort()
  expect(mediaNames).toEqual([
    'word/media/anim.gif',
    'word/media/pic1.png',
    'word/media/pic2.jpg',
    'word/media/pic3.png',
    'word/media/pic4.png',
    'word/media/pic5.jpeg',
    'word/media/pic6.png',
    'word/media/vector.emf',
  ])
  // Animated GIF and unreadable EMF stayed byte-for-byte identical.
  expect(Buffer.from(after['word/media/anim.gif']!).equals(animatedGif)).toBe(true)
  expect(Buffer.from(after['word/media/vector.emf']!).equals(fakeEmf)).toBe(true)
  // Document text stayed intact.
  expect(strFromU8(after['word/document.xml']!)).toContain('Media test document')
  expect(problems).toEqual([])
})

test('PowerPoint: Screenshot inserts what the person picks in the browser dialog and handles cancel', async ({
  page,
}) => {
  await page.addInitScript(() => {
    const state = { calls: 0, stopped: 0, cancelNext: false }
    ;(window as unknown as { __displayMock: typeof state }).__displayMock = state
    const mediaDevices = navigator.mediaDevices ?? ({} as MediaDevices)
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: mediaDevices,
    })
    mediaDevices.getDisplayMedia = async () => {
      state.calls++
      if (state.cancelNext) {
        state.cancelNext = false
        throw new DOMException('Permission denied', 'NotAllowedError')
      }
      const canvas = document.createElement('canvas')
      canvas.width = 640
      canvas.height = 480
      const ctx = canvas.getContext('2d')!
      ctx.fillStyle = '#1464d2'
      ctx.fillRect(0, 0, 320, 480)
      ctx.fillStyle = '#e63c28'
      ctx.fillRect(320, 0, 320, 480)
      const stream = canvas.captureStream(5)
      for (const track of stream.getTracks()) {
        const origStop = track.stop.bind(track)
        track.stop = () => {
          state.stopped++
          origStop()
        }
      }
      return stream
    }
  })

  const problems = await openSlidesDeck(page, sample('plan.pptx'), 'en')

  // First: user cancels the browser dialog -> nothing inserted, no error dialog.
  await page.evaluate(() => {
    ;(window as unknown as { __displayMock: { cancelNext: boolean } }).__displayMock.cancelNext =
      true
  })
  await page.locator('.ribbon-tab', { hasText: /^Insert$/ }).click()
  const shotBtn = page
    .locator('.ribbon-body button')
    .filter({ hasText: /^Screenshot$/ })
    .first()
  await expect(shotBtn).toBeVisible({ timeout: 15_000 })
  await shotBtn.click()
  await expect
    .poll(() =>
      page.evaluate(
        () => (window as unknown as { __displayMock: { calls: number } }).__displayMock.calls,
      ),
    )
    .toBe(1)
  await expect(page.locator('.screenshot-dlg')).toHaveCount(0)

  // Second: user picks a source -> picture inserted and stream track stopped.
  await shotBtn.click()
  await expect
    .poll(async () => {
      const slides = await page.evaluate(() =>
        (
          window as unknown as {
            slidesApi: { getRenderSlides(): Promise<Array<{ nodes: Array<{ type: string }> }>> }
          }
        ).slidesApi.getRenderSlides(),
      )
      return slides[0]?.nodes.filter((n) => n.type === 'picture').length ?? 0
    })
    .toBe(1)

  const mockState = await page.evaluate(
    () =>
      (window as unknown as { __displayMock: { calls: number; stopped: number } }).__displayMock,
  )
  expect(mockState.calls).toBe(2)
  expect(mockState.stopped).toBeGreaterThanOrEqual(1)

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: /^Save ?\(/ }).click(),
  ])
  const savedBuf = await contents(download)
  const savedParts = unzipSync(savedBuf)
  const pngKey = Object.keys(savedParts).find(
    (k) => /^ppt\/media\/.*\.png$/.test(k) && k !== 'ppt/media/image1.png',
  )
  expect(pngKey).toBeTruthy()
  const png = Buffer.from(savedParts[pngKey!]!)
  expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([640, 480])
  expect(problems).toEqual([])
})

test('PowerPoint: a frame of an inserted video becomes its cover picture', async ({ page }) => {
  const problems = await openSlidesDeck(page, sample('plan.pptx'), 'en')

  // Record a real short WebM video with a bright green frame in the browser.
  const webmBase64 = await page.evaluate(async () => {
    const canvas = document.createElement('canvas')
    canvas.width = 320
    canvas.height = 180
    const ctx = canvas.getContext('2d')!
    const stream = canvas.captureStream(15)
    const mime = MediaRecorder.isTypeSupported('video/webm;codecs=vp8')
      ? 'video/webm;codecs=vp8'
      : 'video/webm'
    const rec = new MediaRecorder(stream, { mimeType: mime })
    const chunks: Blob[] = []
    rec.ondataavailable = (e) => {
      if (e.data.size > 0) chunks.push(e.data)
    }
    const stopped = new Promise<void>((resolve) => {
      rec.onstop = () => resolve()
    })
    rec.start()
    for (let f = 0; f < 8; f++) {
      ctx.fillStyle = '#20d840'
      ctx.fillRect(0, 0, 320, 180)
      ctx.fillStyle = '#ffe020'
      ctx.fillRect(60, 40, 200, 100)
      await new Promise((r) => setTimeout(r, 40))
    }
    rec.stop()
    await stopped
    for (const t of stream.getTracks()) t.stop()
    const bytes = new Uint8Array(await new Blob(chunks, { type: 'video/webm' }).arrayBuffer())
    let bin = ''
    for (let i = 0; i < bytes.length; i += 0x8000)
      bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
    return btoa(bin)
  })

  const added = await page.evaluate(
    (base64) =>
      (
        window as unknown as {
          slidesApi: {
            addMediaBytes(op: {
              slideIndex: number
              kind: 'video'
              base64: string
              ext: string
              fitWidthPx: number
              name: string
            }): Promise<{ sourceId: string } | null>
          }
        }
      ).slidesApi.addMediaBytes({
        slideIndex: 0,
        kind: 'video',
        base64,
        ext: 'webm',
        fitWidthPx: 960,
        name: 'clip.webm',
      }),
    webmBase64,
  )
  expect(added?.sourceId).toBeTruthy()

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.evaluate(() =>
      (window as unknown as { slidesApi: { save(): Promise<unknown> } }).slidesApi.save(),
    ),
  ])
  const savedBuf = await contents(download)
  const savedParts = unzipSync(savedBuf)
  const videoKey = Object.keys(savedParts).find((k) => /^ppt\/media\/.*\.webm$/.test(k))
  const posterKey = Object.keys(savedParts).find(
    (k) => /^ppt\/media\/.*\.png$/.test(k) && k !== 'ppt/media/image1.png',
  )
  expect(videoKey).toBeTruthy()
  expect(posterKey).toBeTruthy()

  // Verify the saved poster PNG actually holds the green/yellow pixels from the video frame
  // (not GenOffice's solid dark fallback).
  const posterPng = Buffer.from(savedParts[posterKey!]!)
  expect([posterPng.readUInt32BE(16), posterPng.readUInt32BE(20)]).toEqual([320, 180])
  const sampleColors = await page.evaluate(async (b64) => {
    const img = new Image()
    img.src = `data:image/png;base64,${b64}`
    await img.decode()
    const c = document.createElement('canvas')
    c.width = img.width
    c.height = img.height
    const ctx = c.getContext('2d')!
    ctx.drawImage(img, 0, 0)
    const corner = Array.from(ctx.getImageData(10, 10, 1, 1).data)
    const center = Array.from(ctx.getImageData(160, 90, 1, 1).data)
    return { corner, center }
  }, posterPng.toString('base64'))
  // Corner should be green (~32, 216, 64), center should be yellow (~255, 224, 32).
  expect(sampleColors.corner[1]!).toBeGreaterThan(150)
  expect(sampleColors.corner[0]!).toBeLessThan(100)
  expect(sampleColors.center[0]!).toBeGreaterThan(180)
  expect(sampleColors.center[1]!).toBeGreaterThan(160)
  expect(sampleColors.center[2]!).toBeLessThan(100)
  expect(problems).toEqual([])
})

test('PowerPoint: a video is inserted also when the code for its cover picture can not be loaded', async ({
  page,
}) => {
  await openSlidesDeck(page, sample('plan.pptx'), 'en')
  let refused = 0
  await page.route('**/video-poster-*.js', (route) => {
    refused += 1
    return route.abort()
  })
  const added = await page.evaluate(
    (base64) =>
      (
        window as unknown as {
          slidesApi: { addMediaBytes(op: object): Promise<{ sourceId: string } | null> }
        }
      ).slidesApi.addMediaBytes({
        ...{ slideIndex: 0, kind: 'video', ext: 'webm', fitWidthPx: 960, name: 'clip.webm' },
        base64,
      }),
    sample('clip.webm').toString('base64'),
  )
  expect(added?.sourceId).toBeTruthy()
  expect(refused).toBe(1)
})

test('Excel: Screenshot inserts what the person picks in the browser dialog', async ({ page }) => {
  await page.addInitScript(() => {
    const state = { calls: 0, stopped: 0 }
    ;(window as unknown as { __displayMock: typeof state }).__displayMock = state
    const mediaDevices = navigator.mediaDevices ?? ({} as MediaDevices)
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: mediaDevices,
    })
    mediaDevices.getDisplayMedia = async () => {
      state.calls++
      const canvas = document.createElement('canvas')
      canvas.width = 400
      canvas.height = 300
      const ctx = canvas.getContext('2d')!
      ctx.fillStyle = '#2090e0'
      ctx.fillRect(0, 0, 400, 300)
      const stream = canvas.captureStream(5)
      for (const track of stream.getTracks()) {
        const origStop = track.stop.bind(track)
        track.stop = () => {
          state.stopped++
          origStop()
        }
      }
      return stream
    }
  })

  const problems = await open(page, 'sheets', 'sales.xlsx', undefined, '', 'en')
  await expect(page.locator('canvas[id^=univer-sheet-main-canvas]').first()).toBeVisible({
    timeout: 30_000,
  })
  await page
    .getByRole('navigation', { name: 'Workbook' })
    .getByRole('button', { name: 'Insert', exact: true })
    .click()
  const shotBtn = page.getByRole('button', { name: /Screenshot/i }).first()
  await expect(shotBtn).toBeVisible({ timeout: 15_000 })
  await shotBtn.click()
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          (window as unknown as { __displayMock: { calls: number; stopped: number } })
            .__displayMock,
      ),
    )
    .toEqual({ calls: 1, stopped: 1 })

  const saveBtn = page.getByRole('button', { name: /^Save \(/ })
  await expect(saveBtn).toBeEnabled({ timeout: 15_000 })
  const [download] = await Promise.all([page.waitForEvent('download'), saveBtn.click()])
  const savedParts = unzipSync(await contents(download))
  const pngKey = Object.keys(savedParts).find((k) => /^xl\/media\/.*\.png$/.test(k))
  expect(pngKey).toBeTruthy()
  const png = Buffer.from(savedParts[pngKey!]!)
  expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([400, 300])
  expect(problems).toEqual([])
})
