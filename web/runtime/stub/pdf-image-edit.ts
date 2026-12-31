import * as original from '../../../apps/pdf/src/main/image-edit'
import { loadPdfium } from '../../apps/pdf-pdfium'
import { unlockedIfPdfiumRefusesLock } from '../../pdf/lock'

export * from '../../../apps/pdf/src/main/image-edit'

export const verifyImageEdits: typeof original.verifyImageEdits = async (saved, edits, password) =>
  original.verifyImageEdits(
    await unlockedIfPdfiumRefusesLock(saved, password, loadPdfium),
    edits,
    password,
  )
