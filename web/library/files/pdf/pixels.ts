import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  decodeImage,
  encodePng,
  isImageCodecLoaded,
  loadImageCodecFromBytes,
  type DecodedRgba,
} from '../../../runtime/image-codec'
import { inBase64, Unusable } from './rule'

export type Pixels = DecodedRgba
const BYTES_OF_A_PIXEL = 4

export function loadPictures(): void {
  if (isImageCodecLoaded()) return
  loadImageCodecFromBytes(new Uint8Array(readFileSync(join(__dirname, 'image-codec.wasm'))))
}

const [START_OF_JPEG, EXIF, START_OF_PIXELS] = [0xffd8, 0xffe1, 0xffda]
const EXIF_ORIENTATION = 0x0112
const BYTES_OF_AN_ENTRY = 12

/** 1 to 8, as EXIF counts them: a phone saves a photo as its sensor saw it, and says here how it was held. */
function orientationOf(file: Buffer): number {
  if (file.length < 4 || file.readUInt16BE(0) !== START_OF_JPEG) return 1
  for (let at = 2; at + 4 <= file.length; at += 2 + file.readUInt16BE(at + 2)) {
    const marker = file.readUInt16BE(at)
    if (marker === START_OF_PIXELS || marker < 0xff00) return 1
    const content = file.subarray(at + 4, at + 2 + file.readUInt16BE(at + 2))
    if (marker === EXIF && content.toString('latin1', 0, 6) === 'Exif\0\0')
      return orientationIn(content.subarray(6))
  }
  return 1
}

function orientationIn(exif: Buffer): number {
  if (exif.length < 8) return 1
  const isLittleEndian = exif.toString('latin1', 0, 2) === 'II'
  const short = (at: number) => (isLittleEndian ? exif.readUInt16LE(at) : exif.readUInt16BE(at))
  const first = isLittleEndian ? exif.readUInt32LE(4) : exif.readUInt32BE(4)
  if (first + 2 > exif.length) return 1
  for (let entry = 0; entry < short(first); entry++) {
    const at = first + 2 + entry * BYTES_OF_AN_ENTRY
    if (at + BYTES_OF_AN_ENTRY > exif.length) return 1
    if (short(at) === EXIF_ORIENTATION) return short(at + 8)
  }
  return 1
}

/** A browser shows a picture so, and GenOffice takes it from there. */
function upright({ width, height, rgba }: Pixels, orientation: number): Pixels {
  if (!(orientation >= 2 && orientation <= 8)) return { width, height, rgba }
  const isOnItsSide = orientation >= 5
  const [wide, high] = isOnItsSide ? [height, width] : [width, height]
  const isFromTheRight = [2, 3, 7, 8].includes(orientation)
  const isFromBelow = [3, 4, 6, 7].includes(orientation)
  const from = new Uint32Array(rgba.buffer, rgba.byteOffset, width * height)
  const to = new Uint32Array(width * height)
  for (let y = 0; y < high; y++)
    for (let x = 0; x < wide; x++) {
      const [along, down] = isOnItsSide ? [y, x] : [x, y]
      const column = isFromTheRight ? width - 1 - along : along
      const row = isFromBelow ? height - 1 - down : down
      to[y * wide + x] = from[row * width + column]!
    }
  return { width: wide, height: high, rgba: new Uint8Array(to.buffer) }
}

export function pixelsOf(picture: Uint8Array | string): Pixels {
  loadPictures()
  const file = Buffer.from(inBase64(picture), 'base64')
  const pixels = decodeImage(file)
  if (pixels) return upright(pixels, orientationOf(file))
  throw new Unusable(
    'The "image" is not a picture that can be read: pass a whole PNG or JPEG file of at most 16384 pixels a side.',
  )
}

export function pngOf({ rgba, width, height }: Pixels): string {
  loadPictures()
  const png = encodePng(rgba, width, height)
  if (!png) throw new Unusable(`a picture of ${width} by ${height} pixels is too large.`)
  return inBase64(png)
}

type Area = readonly [left: number, top: number, width: number, height: number]
export function cutOut(picture: Pixels, [left, top, width, height]: Area): Pixels {
  const rgba = new Uint8Array(width * height * BYTES_OF_A_PIXEL)
  for (let row = 0; row < height; row++) {
    const start = ((top + row) * picture.width + left) * BYTES_OF_A_PIXEL
    const line = picture.rgba.subarray(start, start + width * BYTES_OF_A_PIXEL)
    rgba.set(line, row * width * BYTES_OF_A_PIXEL)
  }
  return { rgba, width, height }
}
