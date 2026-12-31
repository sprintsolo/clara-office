import * as original from '../../../apps/pdf/src/main/text-edit'
import { loadPdfium } from '../../apps/pdf-pdfium'
import { unlockedIfPdfiumRefusesLock } from '../../pdf/lock'

export * from '../../../apps/pdf/src/main/text-edit'

export const verifyTextEdits: typeof original.verifyTextEdits = async (saved, edits, password) =>
  original.verifyTextEdits(
    await unlockedIfPdfiumRefusesLock(saved, password, loadPdfium),
    edits,
    password,
  )
