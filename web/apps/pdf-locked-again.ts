import { decryptDocument } from '../runtime/stub/pdf-crypt'
import { lockAgain } from '../pdf/lock'
import { passwordOfShownPdf } from './pdf-password'

/** A new file from the shown PDF opens with the same passwords and gives the same rights. */
export async function lockedAsBefore(
  file: Uint8Array,
  make: (unlocked: Uint8Array) => Promise<Uint8Array>,
): Promise<Uint8Array> {
  const { bytes, protection } = await decryptDocument(file, passwordOfShownPdf() ?? '')
  const made = await make(bytes)
  return protection ? lockAgain(made, protection) : made
}
