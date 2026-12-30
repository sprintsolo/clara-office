import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { crc32, deflateSync } from 'node:zlib'
import { init, type WrappedPdfiumModule } from '@embedpdf/pdfium'

type Memory = { HEAPU8: Uint8Array; wasmExports: { malloc(bytes: number): number } }

const DOTS_PER_INCH_OF_DOCS_EXPORT = 192
const POINTS_PER_INCH = 72
const WHITE = 0xffffffff
const WITH_ANNOTATIONS = 0x01
const RED_FIRST = 0x10
const NO_ALPHA = 0

function chunk(type: string, data: Uint8Array): Buffer {
  const name = Buffer.from(type, 'latin1')
  const [length, checksum] = [Buffer.alloc(4), Buffer.alloc(4)]
  length.writeUInt32BE(data.length)
  checksum.writeUInt32BE(crc32(data, crc32(name)))
  return Buffer.concat([length, name, data, checksum])
}

function pngOf(pixels: Uint8Array, width: number, height: number): Uint8Array {
  const rows = Buffer.alloc((width * 3 + 1) * height)
  for (let y = 0, to = 0; y < height; y++) {
    to++
    for (let from = y * width * 4, end = from + width * 4; from < end; from += 4) {
      rows[to++] = pixels[from]!
      rows[to++] = pixels[from + 1]!
      rows[to++] = pixels[from + 2]!
    }
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width)
  header.writeUInt32BE(height, 4)
  header[8] = 8
  header[9] = 2
  return Buffer.concat([
    Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(rows)),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

function drawPage(pdfium: WrappedPdfiumModule, document: number, index: number): Uint8Array {
  const page = pdfium.FPDF_LoadPage(document, index)
  if (!page) throw new Error(`Page ${index} of the PDF can not be read.`)
  const pixels = (points: number) =>
    Math.round((points / POINTS_PER_INCH) * DOTS_PER_INCH_OF_DOCS_EXPORT)
  const width = pixels(pdfium.FPDF_GetPageWidthF(page))
  const height = pixels(pdfium.FPDF_GetPageHeightF(page))
  const bitmap = pdfium.FPDFBitmap_Create(width, height, NO_ALPHA)
  if (!bitmap) throw new Error(`Page ${index} of the PDF is too large for a picture.`)
  try {
    pdfium.FPDFBitmap_FillRect(bitmap, 0, 0, width, height, WHITE)
    const flags = WITH_ANNOTATIONS | RED_FIRST
    pdfium.FPDF_RenderPageBitmap(bitmap, page, 0, 0, width, height, 0, flags)
    const start = pdfium.FPDFBitmap_GetBuffer(bitmap)
    const { HEAPU8 } = pdfium.pdfium as unknown as Memory
    return pngOf(HEAPU8.subarray(start, start + width * height * 4), width, height)
  } finally {
    pdfium.FPDFBitmap_Destroy(bitmap)
    pdfium.FPDF_ClosePage(page)
  }
}

export async function drawPages(
  pdf: Uint8Array,
  pages: readonly number[],
): Promise<{ page: number; bytes: Uint8Array }[]> {
  const wasm = readFileSync(join(__dirname, 'pdfium.wasm'))
  const pdfium = await init({ wasmBinary: new Uint8Array(wasm).buffer })
  pdfium.PDFiumExt_Init()
  const memory = pdfium.pdfium as unknown as Memory
  const start = memory.wasmExports.malloc(pdf.length)
  memory.HEAPU8.set(pdf, start)
  const document = pdfium.FPDF_LoadMemDocument(start, pdf.length, '')
  if (!document) throw new Error('The PDF can not be read.')
  return pages.map((page) => ({ page, bytes: drawPage(pdfium, document, page) }))
}
