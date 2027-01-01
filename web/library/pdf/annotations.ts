import type { Pdfium } from './pdfium'

export function* annotationsOn<T>(
  pdfium: Pdfium,
  page: number,
  read: (annotation: number, index: number) => T,
): Generator<T> {
  const count = pdfium.FPDFPage_GetAnnotCount(page)
  for (let index = 0; index < count; index++) {
    const annotation = pdfium.FPDFPage_GetAnnot(page, index)
    if (!annotation) continue
    try {
      yield read(annotation, index)
    } finally {
      pdfium.FPDFPage_CloseAnnot(annotation)
    }
  }
}
