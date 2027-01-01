import type { loadPdfium } from '../../../apps/pdf/src/main/text-edit'

type Pdfium = Awaited<ReturnType<typeof loadPdfium>>
const BGRX = 3
const WHITE = 0xffffffff
const WITH_ANNOTATIONS = 1

export function pixelsOf(
  pdfium: Pdfium,
  document: number,
  index: number,
  scale: number,
): Uint8Array {
  const page = pdfium._FPDF_LoadPage(document, index)
  if (!page) throw new Error(`Page ${index + 1} cannot be drawn`)
  const width = Math.ceil(pdfium._FPDF_GetPageWidthF(page) * scale)
  const height = Math.ceil(pdfium._FPDF_GetPageHeightF(page) * scale)
  const bitmap = pdfium._FPDFBitmap_CreateEx(width, height, BGRX, 0, 0)
  try {
    if (!bitmap) throw new Error(`Page ${index + 1} is too large to draw`)
    pdfium._FPDFBitmap_FillRect(bitmap, 0, 0, width, height, WHITE)
    pdfium._FPDF_RenderPageBitmap(bitmap, page, 0, 0, width, height, 0, WITH_ANNOTATIONS)
    const start = pdfium._FPDFBitmap_GetBuffer(bitmap)
    const length = pdfium._FPDFBitmap_GetStride(bitmap) * height
    return pdfium.HEAPU8.slice(start, start + length)
  } finally {
    if (bitmap) pdfium._FPDFBitmap_Destroy(bitmap)
    pdfium._FPDF_ClosePage(page)
  }
}
