import { assertOpensWith, lockAgain } from '../pdf/lock'
import { decryptDocument } from '../runtime/stub/pdf-crypt'
import { passwordOfShownPdf } from './pdf-password'
import { loadPdfium } from './pdf-pdfium'

export async function lockedAsBefore(
  file: Uint8Array,
  make: (unlocked: Uint8Array) => Promise<Uint8Array>,
): Promise<Uint8Array> {
  const password = passwordOfShownPdf() ?? ''
  const { bytes, protection } = await decryptDocument(file, password)
  const made = await make(bytes)
  if (!protection) return made
  const locked = await lockAgain(made, protection)
  await assertOpensWith(password, locked, loadPdfium)
  return locked
}
