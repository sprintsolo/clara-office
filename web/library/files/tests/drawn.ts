import { loadPdfium, withDocument } from '../../../../apps/pdf/src/main/text-edit'

/** Each pixel is a point of the page, from white, 255, to black, 0. */
export async function drawn(file: Uint8Array, [width, height] = [400, 300]) {
  const pdfium = await loadPdfium()
  const pixels = await withDocument(pdfium, file, async (document) => {
    const page = pdfium._FPDF_LoadPage(document, 0)
    const bitmap = pdfium._FPDFBitmap_CreateEx(width, height, 4, 0, 0)
    pdfium._FPDFBitmap_FillRect(bitmap, 0, 0, width, height, 0xffffffff)
    pdfium._FPDF_RenderPageBitmap(bitmap, page, 0, 0, width, height, 0, 0)
    const start = pdfium._FPDFBitmap_GetBuffer(bitmap)
    return pdfium.HEAPU8.slice(start, start + width * height * 4)
  })
  return (x: number, y: number) => pixels[((height - y) * width + x) * 4]!
}
