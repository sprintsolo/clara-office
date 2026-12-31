import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { init } from '@embedpdf/pdfium'
import {
  decodeImage,
  encodeJpeg,
  encodePng,
  isImageCodecLoaded,
  loadImageCodecFromBytes,
} from '../../../runtime/image-codec'
import type { PdfRect } from '../contract'
import { inRepo } from './library'

export const [RED, GREEN, BLUE, YELLOW, WHITE] = [
  [255, 0, 0],
  [0, 255, 0],
  [0, 0, 255],
  [255, 255, 0],
  [255, 255, 255],
] as const
export type Color = readonly number[]

function codec() {
  if (!isImageCodecLoaded())
    loadImageCodecFromBytes(new Uint8Array(inRepo('web/engine/dist/image-codec.wasm')))
}

const SIZE_OF_A_CELL = 16
/** Rows of cells, each of one color. */
function pixelsOf(rows: readonly (readonly Color[])[], opacity: number) {
  const [width, height] = [rows[0]!.length * SIZE_OF_A_CELL, rows.length * SIZE_OF_A_CELL]
  const rgba = new Uint8Array(width * height * 4)
  for (let pixel = 0; pixel < width * height; pixel++) {
    const [x, y] = [pixel % width, Math.floor(pixel / width)]
    const cell = rows[Math.floor(y / SIZE_OF_A_CELL)]![Math.floor(x / SIZE_OF_A_CELL)]!
    rgba.set([...cell, Math.round(opacity * 255)], pixel * 4)
  }
  return { rgba, width, height }
}

export function pngOf(rows: readonly (readonly Color[])[], { opacity = 1 } = {}): Uint8Array {
  codec()
  const { rgba, width, height } = pixelsOf(rows, opacity)
  return encodePng(rgba, width, height)!
}

/** A photo as a phone saves it, with how it was held. */
export function jpegOf(rows: readonly (readonly Color[])[], orientation: number): Uint8Array {
  codec()
  const { rgba, width, height } = pixelsOf(rows, 1)
  const jpeg = encodeJpeg(rgba, width, height, 95)!
  const ORIENTATION = [0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, orientation, 0, 0]
  const exif = [
    ...Buffer.from('Exif\0\0MM\0*\0\0\0\x08', 'latin1'),
    0,
    1,
    ...ORIENTATION,
    0,
    0,
    0,
    0,
  ]
  return Uint8Array.from([0xff, 0xd8, 0xff, 0xe1, 0, exif.length + 2, ...exif, ...jpeg.slice(2)])
}

export const sizeOf = (picture: Uint8Array) => {
  codec()
  const { width, height } = decodeImage(picture)!
  return { width, height }
}

const pdfiumFile = createRequire(import.meta.url).resolve('@embedpdf/pdfium/pdfium.wasm')
const FPDF_ANNOT = 1
const PIXELS_PER_POINT = 2

/** The page as a viewer shows it. */
export async function shown(file: Uint8Array, index = 0) {
  const { pdfium, ...api } = await init({
    wasmBinary: new Uint8Array(readFileSync(pdfiumFile)).buffer,
  })
  api.PDFiumExt_Init()
  const memory = pdfium as unknown as { HEAPU8: Uint8Array }
  const start = pdfium.wasmExports.malloc(file.length)
  memory.HEAPU8.set(file, start)
  const document = api.FPDF_LoadMemDocument(start, file.length, '')
  const page = api.FPDF_LoadPage(document, index)
  const [width, height] = [api.FPDF_GetPageWidthF(page), api.FPDF_GetPageHeightF(page)].map(
    (side) => Math.round(side * PIXELS_PER_POINT),
  ) as [number, number]
  const bitmap = api.FPDFBitmap_Create(width, height, 0)
  api.FPDFBitmap_FillRect(bitmap, 0, 0, width, height, 0xffffffff)
  api.FPDF_RenderPageBitmap(bitmap, page, 0, 0, width, height, 0, FPDF_ANNOT)
  const at = api.FPDFBitmap_GetBuffer(bitmap)
  const bgrx = memory.HEAPU8.slice(at, at + width * height * 4)
  const colorAt = (column: number, row: number): Color => {
    const pixel = (row * width + column) * 4
    return [bgrx[pixel + 2]!, bgrx[pixel + 1]!, bgrx[pixel]!]
  }
  return {
    /** In points from the lower left corner that the viewer shows. */
    color: (x: number, y: number): Color =>
      colorAt(Math.floor(x * PIXELS_PER_POINT), height - 1 - Math.floor(y * PIXELS_PER_POINT)),
    /** Around all that is not white in this part. */
    ink([left, bottom, right, top]: PdfRect): PdfRect | null {
      let found: [number, number, number, number] | null = null
      for (let y = bottom * PIXELS_PER_POINT; y < top * PIXELS_PER_POINT; y++)
        for (let x = left * PIXELS_PER_POINT; x < right * PIXELS_PER_POINT; x++) {
          if (colorAt(x, height - 1 - y).every((each) => each > 200)) continue
          found ??= [x, y, x, y]
          found = [
            Math.min(found[0], x),
            Math.min(found[1], y),
            Math.max(found[2], x),
            Math.max(found[3], y),
          ]
        }
      return found && (found.map((side) => side / PIXELS_PER_POINT) as unknown as PdfRect)
    },
  }
}
