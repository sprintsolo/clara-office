import * as original from '../../../apps/pdf/src/main/text-edit'
import { loadPdfium } from '../../apps/pdf-pdfium'
import type { EditBesideOthers } from '../../apps/pdf-new-text'
import { writtenAsSaved } from '../../apps/pdf-text-as-saved'
import { unlockedIfPdfiumRefusesLock } from '../../pdf/lock'

export * from '../../../apps/pdf/src/main/text-edit'

export const verifyTextEdits: typeof original.verifyTextEdits = async (saved, edits, password) =>
  original.verifyTextEdits(
    await unlockedIfPdfiumRefusesLock(saved, password, loadPdfium),
    edits,
    password,
  )

const ONLY_ONE_IS_SAVED =
  'another unsaved change is in the same piece of text, and a save keeps only one of them; rewrite the paragraph with edit_block, or save first'

async function isSavedWithOthers(file: Uint8Array, edit: EditBesideOthers): Promise<boolean> {
  if (!edit.others?.length) return true
  const others = edit.others.map((other) => ({ ...other, pageIndex: edit.pageIndex }))
  return (await writtenAsSaved(file, [...others, edit])).isWritten(edit)
}

export const validateTextEdits: typeof original.validateTextEdits = async (file, edits, probe) => {
  const answers = await original.validateTextEdits(file, edits, probe)
  return Promise.all(
    answers.map(async (answer, index) =>
      answer.reason || (await isSavedWithOthers(file, edits[index]!))
        ? answer
        : { ...answer, reason: ONLY_ONE_IS_SAVED },
    ),
  )
}
