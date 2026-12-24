import { readFileSync } from 'node:fs'
import { unzipSync } from 'fflate'
import { expect, test } from 'vitest'
import { clipboard, createNativeImage } from '../runtime/image'

const deck = unzipSync(readFileSync(new URL('./samples/plan.pptx', import.meta.url)))
const [name, png] = Object.entries(deck).find(([path]) => path.endsWith('.png'))!
const nativeImage = createNativeImage(() => png)

test('a picture has its real size, and its pixels are refused by name', () => {
  const view = new DataView(png.buffer, png.byteOffset)
  const size = { width: view.getUint32(16), height: view.getUint32(20) }
  expect(nativeImage.createFromPath(name).getSize()).toEqual(size)
  const image = nativeImage.createFromBuffer(png)
  expect(image.isEmpty()).toBe(false)
  expect(image.toPNG().equals(Buffer.from(png))).toBe(true)
  expect(() => image.resize()).toThrow('nativeImage.resize')
  expect(() => image.toBitmap()).toThrow('nativeImage.toBitmap')
})

test('bytes that are no picture give an empty image, as Electron does', () => {
  const image = nativeImage.createFromBuffer(Buffer.from('not a picture, but long enough'))
  expect(image.isEmpty()).toBe(true)
  expect(image.getSize()).toEqual({ width: 0, height: 0 })
  expect(image.toPNG().length).toBe(0)
  expect(image.resize().isEmpty()).toBe(true)
})

test('each clipboard write replaces what was there', () => {
  clipboard.writeBuffer('app.marker', Buffer.from('1'))
  expect(clipboard.readBuffer('app.marker').toString()).toBe('1')
  clipboard.writeText('later')
  expect(clipboard.readBuffer('app.marker').length).toBe(0)
  expect(clipboard.readText()).toBe('later')
  expect(clipboard.availableFormats()).toEqual(['text/plain'])
})
