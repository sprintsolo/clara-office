import { readFileSync } from 'node:fs'
import { deflateSync } from 'node:zlib'
import { unzipSync } from 'fflate'
import { beforeAll, describe, expect, test, vi } from 'vitest'
import { createNativeImage } from '../runtime/image'
import { loadImageCodecFromBytes } from '../runtime/image-codec'
import { identifyImageFormat, unreadableFormatMessage } from '../runtime/image-format'

const wasmBytes = readFileSync(new URL('../engine/dist/image-codec.wasm', import.meta.url))
const deck = unzipSync(readFileSync(new URL('./samples/plan.pptx', import.meta.url)))
const [, samplePng] = Object.entries(deck).find(([path]) => path.endsWith('.png'))!

function makeRgbaPng(
  width: number,
  height: number,
  pixel: (x: number, y: number) => [number, number, number, number],
): Buffer {
  const crcTable = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    crcTable[n] = c >>> 0
  }
  const crc32 = (data: Uint8Array) => {
    let c = 0xffffffff
    for (let i = 0; i < data.length; i++) c = crcTable[(c ^ data[i]!) & 0xff]! ^ (c >>> 8)
    return (c ^ 0xffffffff) >>> 0
  }
  const chunk = (type: string, data: Uint8Array) => {
    const out = Buffer.alloc(12 + data.length)
    out.writeUInt32BE(data.length, 0)
    out.write(type, 4, 4, 'ascii')
    out.set(data, 8)
    out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length)
    return out
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8
  ihdr[9] = 6
  const raw = Buffer.alloc(height * (1 + width * 4))
  for (let y = 0; y < height; y++) {
    const row = y * (1 + width * 4)
    raw[row] = 0
    for (let x = 0; x < width; x++) {
      const [r, g, b, a] = pixel(x, y)
      const o = row + 1 + x * 4
      raw[o] = r
      raw[o + 1] = g
      raw[o + 2] = b
      raw[o + 3] = a
    }
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

function makeBmp(width: number, height: number, r: number, g: number, b: number): Buffer {
  const rowSize = Math.ceil((width * 3) / 4) * 4
  const pixelBytes = rowSize * height
  const out = Buffer.alloc(54 + pixelBytes)
  out.write('BM', 0, 'ascii')
  out.writeUInt32LE(out.length, 2)
  out.writeUInt32LE(54, 10)
  out.writeUInt32LE(40, 14)
  out.writeInt32LE(width, 18)
  out.writeInt32LE(height, 22)
  out.writeUInt16LE(1, 26)
  out.writeUInt16LE(24, 28)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const o = 54 + y * rowSize + x * 3
      out[o] = b
      out[o + 1] = g
      out[o + 2] = r
    }
  }
  return out
}

beforeAll(() => {
  loadImageCodecFromBytes(wasmBytes)
})

test('loadImageCodec is idempotent and coalesces concurrent calls', async () => {
  vi.resetModules()
  let fetches = 0
  vi.stubGlobal('fetch', async () => {
    fetches++
    return new Response(wasmBytes, { headers: { 'Content-Type': 'application/wasm' } })
  })
  try {
    const fresh = await import('../runtime/image-codec')
    expect(fresh.isImageCodecLoaded()).toBe(false)
    await Promise.all([fresh.loadImageCodec('codec.wasm'), fresh.loadImageCodec('codec.wasm')])
    expect(fresh.isImageCodecLoaded()).toBe(true)
    expect(fetches).toBe(1)
    await fresh.loadImageCodec('codec.wasm')
    expect(fetches).toBe(1)
  } finally {
    vi.unstubAllGlobals()
  }
})

describe('NativeImage backed by image-codec.wasm', () => {
  const nativeImage = createNativeImage(() => samplePng)

  test('decodes PNG, preserves opacity check in BGRA toBitmap, crops, resizes and encodes PNG/JPEG', () => {
    const opaquePng = makeRgbaPng(120, 80, (x) =>
      x < 60 ? [220, 40, 20, 255] : [20, 80, 220, 255],
    )
    const img = nativeImage.createFromBuffer(opaquePng)
    expect(img.isEmpty()).toBe(false)
    expect(img.getSize()).toEqual({ width: 120, height: 80 })

    const bgra = img.toBitmap()
    expect(bgra.length).toBe(120 * 80 * 4)
    expect([bgra[0], bgra[1], bgra[2], bgra[3]]).toEqual([20, 40, 220, 255])

    const rightHalf = img.crop({ x: 60, y: 0, width: 60, height: 80 })
    expect(rightHalf.getSize()).toEqual({ width: 60, height: 80 })
    const rightBgra = rightHalf.toBitmap()
    expect([rightBgra[0], rightBgra[1], rightBgra[2], rightBgra[3]]).toEqual([220, 80, 20, 255])

    const scaled = img.resize({ width: 60 })
    expect(scaled.getSize()).toEqual({ width: 60, height: 40 })

    const pngOut = scaled.toPNG()
    expect([...pngOut.subarray(0, 4)]).toEqual([0x89, 0x50, 0x4e, 0x47])
    expect(nativeImage.createFromBuffer(pngOut).getSize()).toEqual({ width: 60, height: 40 })

    const jpegHigh = scaled.toJPEG(95)
    const jpegLow = scaled.toJPEG(40)
    expect([jpegHigh[0], jpegHigh[1]]).toEqual([0xff, 0xd8])
    expect(jpegLow.length).toBeLessThan(jpegHigh.length)
    expect(nativeImage.createFromBuffer(jpegHigh).getSize()).toEqual({ width: 60, height: 40 })
  })

  test('detects transparency in toBitmap and keeps alpha across resize', () => {
    const transparentPng = makeRgbaPng(40, 40, (x) =>
      x < 20 ? [255, 0, 0, 128] : [0, 255, 0, 255],
    )
    const img = nativeImage.createFromBuffer(transparentPng)
    const bgra = img.toBitmap()
    expect(bgra[3]).toBe(128)

    const resized = img.resize({ width: 20, height: 20, quality: 'best' })
    const outPng = resized.toPNG()
    const reloaded = nativeImage.createFromBuffer(outPng)
    expect(reloaded.getSize()).toEqual({ width: 20, height: 20 })
    expect(reloaded.toBitmap()[3]).toBeLessThan(200)
  })

  test('decodes BMP and converts to PNG', () => {
    const bmp = makeBmp(32, 24, 10, 180, 90)
    const img = nativeImage.createFromBuffer(bmp)
    expect(img.isEmpty()).toBe(false)
    expect(img.getSize()).toEqual({ width: 32, height: 24 })
    const png = img.toPNG()
    expect([...png.subarray(0, 4)]).toEqual([0x89, 0x50, 0x4e, 0x47])
  })

  test('corrupt PNG bytes with valid IHDR header are rejected as empty', () => {
    const corrupt = makeRgbaPng(100, 100, () => [10, 20, 30, 255])
    // Corrupt IDAT payload so header looks valid but pixel decoding must fail.
    corrupt.fill(0xff, 45, corrupt.length - 16)
    const img = nativeImage.createFromBuffer(corrupt)
    expect(img.isEmpty()).toBe(true)
    expect(img.getSize()).toEqual({ width: 0, height: 0 })
    expect(img.toPNG().length).toBe(0)
    expect(img.toJPEG(90).length).toBe(0)
  })
})

describe('image format identification and messages', () => {
  test('identifies magic bytes even when the file extension disagrees', () => {
    const heic = Buffer.from([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 0x68, 0x65, 0x69, 0x63])
    expect(identifyImageFormat(heic, 'photo.jpg')).toBe('HEIC')
    const avif = Buffer.from([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 0x61, 0x76, 0x69, 0x66])
    expect(identifyImageFormat(avif, 'photo.png')).toBe('AVIF')
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>')
    expect(identifyImageFormat(svg, 'media/pic.svg')).toBe('SVG')
    expect(identifyImageFormat(Buffer.from('broken'), 'media/chart.emf')).toBe('EMF')
  })

  test('formats English and Korean unreadable format messages', () => {
    const en = unreadableFormatMessage(['HEIC', 'TIFF', 'HEIC'], 'en')
    expect(en.detail).toContain('HEIC, TIFF')
    const ko = unreadableFormatMessage(['EMF'], 'ko-KR')
    expect(ko.detail).toContain('EMF')
  })
})
