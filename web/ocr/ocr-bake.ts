import { pdfRectToCss } from '../../apps/pdf/src/renderer/annotations'
import type * as original from '../../apps/pdf/src/renderer/ocr-bake'
import { buildOcrBakeInserts as textOfLines } from '../../apps/pdf/src/renderer/ocr-bake'
import { measurePt } from '../../apps/pdf/src/renderer/text-wrap'

const FONTS_OF_NEW_TEXT = 'Arial, "Clara Sans KR", sans-serif'
const SMALLEST = 4

/** GenOffice writes one text for all words at the same height, so columns and cells drift off their words. */
export const buildOcrBakeInserts: typeof original.buildOcrBakeInserts = (page, words, shown) => {
  const geom = { ...shown, userUnit: 1 }
  return words.flatMap((word) => {
    const { width, height } = pdfRectToCss(geom, word.rect, 1)
    const fontSize = Math.min(height, width / measurePt(word.text, 1, FONTS_OF_NEW_TEXT))
    return textOfLines(page, [word], geom).map((insert) => ({
      ...insert,
      text: word.spaceAfter ? `${word.text} ` : word.text,
      fontSize: Math.max(SMALLEST, fontSize),
    }))
  })
}
