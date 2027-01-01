import { assertOpensWith, lockAgain } from '../pdf/lock'
import { decryptDocument } from '../runtime/stub/pdf-crypt'
import { passwordOfShownPdf } from './pdf-password'
import { loadPdfium } from './pdf-pdfium'

export async function allLockedAsBefore(
  file: Uint8Array,
  make: (unlocked: Uint8Array) => Promise<readonly Uint8Array[]>,
  password = passwordOfShownPdf() ?? '',
): Promise<Uint8Array[]> {
  const { bytes, protection } = await decryptDocument(file, password)
  const made = await make(bytes)
  if (!protection) return [...made]
  const locked: Uint8Array[] = []
  for (const each of made) {
    const again = await lockAgain(each, protection)
    await assertOpensWith(password, again, loadPdfium)
    locked.push(again)
  }
  return locked
}

export async function lockedAsBefore(
  file: Uint8Array,
  make: (unlocked: Uint8Array) => Promise<Uint8Array>,
  password?: string,
): Promise<Uint8Array> {
  const [locked] = await allLockedAsBefore(
    file,
    async (unlocked) => [await make(unlocked)],
    password,
  )
  return locked!
}
