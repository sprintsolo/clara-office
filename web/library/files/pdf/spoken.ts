import type { Pdfium } from '../../pdf/pdfium'

const [TEXT, FORM, NOT_THERE] = [1, 5, 0]
const ACTUAL_TEXT = 'ActualText'

function* textObjectsUnder(pdfium: Pdfium, objects: Iterable<number>): Generator<number> {
  for (const object of objects) {
    const type = pdfium.FPDFPageObj_GetType(object)
    if (type === TEXT) yield object
    if (type === FORM)
      yield* textObjectsUnder(
        pdfium,
        Array.from({ length: pdfium.FPDFFormObj_CountObjects(object) }, (_, index) =>
          pdfium.FPDFFormObj_GetObject(object, index),
        ),
      )
  }
}

export const objectsOn = (pdfium: Pdfium, page: number): number[] =>
  Array.from({ length: pdfium.FPDFPage_CountObjects(page) }, (_, index) =>
    pdfium.FPDFPage_GetObject(page, index),
  )

/**
 * A file can give a text in place of the letters that are drawn (ISO 32000-2, 14.9.4), and PDFium
 * reads that.
 */
export function readAsDrawn(pdfium: Pdfium, page: number): ReadonlyMap<number, number> {
  const markOf = new Map<number, number>()
  for (const object of textObjectsUnder(pdfium, objectsOn(pdfium, page)))
    for (let index = 0; index < pdfium.FPDFPageObj_CountMarks(object); index++) {
      const mark = pdfium.FPDFPageObj_GetMark(object, index)
      if (pdfium.FPDFPageObjMark_GetParamValueType(mark, ACTUAL_TEXT) !== NOT_THERE)
        markOf.set(object, mark)
    }
  for (const [object, mark] of markOf) pdfium.FPDFPageObjMark_RemoveParam(object, mark, ACTUAL_TEXT)
  return markOf
}
