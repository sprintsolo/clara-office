import { assertOpensWith, lockAgain } from '../pdf/lock'
import { loadPdfium } from '../runtime/pdf-wasm'
import { decryptDocument } from '../runtime/stub/pdf-crypt'
import { passwordOfShownPdf } from './pdf-password'

/** A new file from the shown PDF opens with the same passwords and gives the same rights. */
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
