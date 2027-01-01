import * as original from '../../../apps/pdf/src/main/text-edit'
import type { TextEditValidation } from '../../../apps/pdf/src/shared/ipc'
import { loadPdfium } from '../../apps/pdf-pdfium'
import type { EditToCheck } from '../../apps/pdf-agent-text'
import { whyNotSaved } from '../../apps/pdf-text-as-saved'
import { unlockedIfPdfiumRefusesLock } from '../../pdf/lock'

export * from '../../../apps/pdf/src/main/text-edit'

export const verifyTextEdits: typeof original.verifyTextEdits = async (saved, edits, password) =>
  original.verifyTextEdits(
    await unlockedIfPdfiumRefusesLock(saved, password, loadPdfium),
    edits,
    password,
  )

const OVERLAPS = 'overlaps another pending text edit'
const ONLY_ONE_IS_SAVED =
  'another unsaved change is in the same piece of text, and a save keeps only one of them; rewrite the paragraph with edit_block, or save first'

async function checkedWithOthers(
  file: Uint8Array,
  { savedWith, ...edit }: EditToCheck,
  answer: TextEditValidation,
): Promise<TextEditValidation> {
  if (answer.reason || !savedWith) return answer
  const { pageIndex } = edit
  const others = savedWith.map((other) => ({ ...other, pageIndex }))
  const reason = await whyNotSaved(file, edit, others)
  return reason ? { ...answer, reason: reason === OVERLAPS ? ONLY_ONE_IS_SAVED : reason } : answer
}

export const validateTextEdits: typeof original.validateTextEdits = async (file, edits, probe) => {
  const answers = await original.validateTextEdits(file, edits, probe)
  return Promise.all(answers.map((answer, at) => checkedWithOthers(file, edits[at]!, answer)))
}
