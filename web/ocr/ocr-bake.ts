import { pdfRectToCss } from '../../apps/pdf/src/renderer/annotations'
import type * as original from '../../apps/pdf/src/renderer/ocr-bake'
import { buildOcrBakeInserts as textOfLines } from '../../apps/pdf/src/renderer/ocr-bake'
import type { TextInsertInput } from '../../apps/pdf/src/shared/ipc'

const SIZE_IN_HEIGHT = 0.82

type FittedInsert = TextInsertInput & { widthOnScan: number }

/** GenOffice writes one text for all words at the same height, so columns and cells drift off their words. */
export const buildOcrBakeInserts: typeof original.buildOcrBakeInserts = (page, words, shown) => {
  const geom = { ...shown, userUnit: 1 }
  return words.flatMap((word) => {
    const { width, height } = pdfRectToCss(geom, word.rect, 1)
    return textOfLines(page, [word], geom).map((insert): FittedInsert => ({
      ...insert,
      text: word.spaceAfter ? `${word.text} ` : word.text,
      fontSize: SIZE_IN_HEIGHT * height,
      widthOnScan: width,
    }))
  })
}
