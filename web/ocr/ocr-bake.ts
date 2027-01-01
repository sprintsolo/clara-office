import { pdfRectToCss } from '../../apps/pdf/src/renderer/annotations'
import type * as original from '../../apps/pdf/src/renderer/ocr-bake'
import { buildOcrBakeInserts as textOfLines } from '../../apps/pdf/src/renderer/ocr-bake'
import { measurePt } from '../../apps/pdf/src/renderer/text-wrap'
import type { TextInsertInput } from '../../apps/pdf/src/shared/ipc'

const FONTS_OF_NEW_TEXT = 'Arial, "Clara Sans KR", sans-serif'

type StretchedInsert = TextInsertInput & { stretchToScan: number }

/** GenOffice writes one text for all words at the same height, so columns and cells drift off their words. */
export const buildOcrBakeInserts: typeof original.buildOcrBakeInserts = (page, words, shown) => {
  const geom = { ...shown, userUnit: 1 }
  return words.flatMap((word) => {
    const { width, height } = pdfRectToCss(geom, word.rect, 1)
    const widthOfText = measurePt(word.text, 1, FONTS_OF_NEW_TEXT)
    const fontSize = Math.min(height, width / widthOfText)
    return textOfLines(page, [word], geom).map((insert): StretchedInsert => ({
      ...insert,
      text: word.spaceAfter ? `${word.text} ` : word.text,
      fontSize,
      stretchToScan: width / (fontSize * widthOfText),
    }))
  })
}
