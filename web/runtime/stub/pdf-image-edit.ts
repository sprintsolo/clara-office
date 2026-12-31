import * as original from '../../../apps/pdf/src/main/image-edit'
import { loadPdfium } from '../../apps/pdf-pdfium'
import { asPdfiumTakesIt } from '../../pdf/lock'

export * from '../../../apps/pdf/src/main/image-edit'

export const verifyImageEdits: typeof original.verifyImageEdits = async (saved, edits, password) =>
  original.verifyImageEdits(await asPdfiumTakesIt(saved, password, loadPdfium), edits, password)
