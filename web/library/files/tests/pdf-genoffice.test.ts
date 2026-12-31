import { expect, test, vi } from 'vitest'
import type { Pdfium } from '../../../../apps/pdf/src/main/text-edit'
import { sample } from './library'
import { blackPictureOf, inFontWithoutFile, planOf } from './pdfs'

/**
 * What GenOffice does without our modules. Such a test fails when GenOffice has solved the problem:
 * docs/upstream.md says what is then removed.
 */
async function genOffice() {
  vi.resetModules()
  const { loadPdfium, withDocument } = await import('../../../../apps/pdf/src/main/text-edit')
  const { readPdfText } = await import('../../../../apps/pdf/src/main/read-text')
  return { pdfium: await loadPdfium(), withDocument, readPdfText }
}

const MB = 2 ** 20
/** Leaves PDFium about as much as a file has left that needs the rest. */
function leave(pdfium: Pdfium, freeMb: number) {
  const pieces: number[] = []
  for (let piece = pdfium._malloc(16 * MB); piece; piece = pdfium._malloc(16 * MB))
    pieces.push(piece)
  for (const piece of pieces.slice(0, Math.ceil(freeMb / 16))) pdfium._free(piece)
}

const darkPixels = (pdfium: Pdfium, document: number, width = 100, height = 100) => {
  const page = pdfium._FPDF_LoadPage(document, 0)
  const bitmap = pdfium._FPDFBitmap_CreateEx(width, height, 4, 0, 0)
  pdfium._FPDFBitmap_FillRect(bitmap, 0, 0, width, height, 0xffffffff)
  pdfium._FPDF_RenderPageBitmap(bitmap, page, 0, 0, width, height, 0, 0)
  const start = pdfium._FPDFBitmap_GetBuffer(bitmap)
  const pixels = pdfium.HEAPU8.subarray(start, start + width * height * 4)
  return pixels.reduce((dark, value, at) => dark + Number(at % 4 === 0 && value < 128), 0)
}

test('GenOffice does not say that a PDF needs more memory than PDFium can have', async () => {
  const { pdfium, readPdfText } = await genOffice()
  leave(pdfium, 48)
  const { message } = await readPdfText(planOf(500_000)).then(
    () => ({ message: '' }),
    (error: Error) => error,
  )
  expect(message).toContain('Aborted')
  expect(message).not.toMatch(/memory/i)
})

test('GenOffice draws nothing, and says nothing, when a picture needs more memory', async () => {
  const side = 4_000
  const picture = blackPictureOf(side, side, [side, side])
  const { pdfium, withDocument } = await genOffice()
  const draw = () =>
    withDocument(pdfium, picture, async (document) => darkPixels(pdfium, document, side, side))
  expect(await draw()).toBe(side * side)
  leave(pdfium, 80)
  expect(await draw()).toBe(0)
})

test('GenOffice draws no Korean text in a font that is not in the file', async () => {
  const { pdfium, withDocument } = await genOffice()
  const draw = (words: string) =>
    withDocument(
      pdfium,
      inFontWithoutFile(words, 'HYGoThic-Medium', 'Korea1', 'UniKS-UCS2-H'),
      async (document) => darkPixels(pdfium, document),
    )
  expect(await draw('계약서')).toBe(0)
})

test('GenOffice opens a PDF of which only the attachments are locked, and they stay locked', async () => {
  const { pdfium, withDocument } = await genOffice()
  type Attachments = {
    _FPDFDoc_GetAttachment(document: number, index: number): number
    _FPDFAttachment_GetFile(file: number, to: number, room: number, length: number): number
  }
  const { _FPDFDoc_GetAttachment, _FPDFAttachment_GetFile } = pdfium as Pdfium & Attachments
  const attached = await withDocument(
    pdfium,
    sample('form-attachment-locked.pdf'),
    async (document) => {
      const room = 1_000
      const [to, length] = [pdfium._malloc(room), pdfium._malloc(4)]
      _FPDFAttachment_GetFile(_FPDFDoc_GetAttachment(document, 0), to, room, length)
      return Buffer.from(pdfium.HEAPU8.slice(to, to + pdfium.HEAP32[length >> 2]!)).toString()
    },
  )
  expect(attached).not.toBe('')
  expect(attached).not.toContain('secret')
})
