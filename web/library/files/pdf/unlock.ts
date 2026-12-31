import { WrongPasswordError } from '../../../../apps/pdf/src/main/pdf-crypt'
import { decryptDocument, isLocked, lockAgain } from '../../../pdf/lock'
import type { LockedForEdits, Unsupported } from '../contract'

export type UnlockedPdf = {
  bytes: Uint8Array
  lockAsBefore(edited: Uint8Array): Promise<Uint8Array>
}

const NEEDS_OWNER: LockedForEdits = {
  status: 'locked',
  password: 'owner',
  reason:
    'The owner of the file forbids changes. The edit needs the password of the owner, and not the one that only opens the file.',
}
const notLockedAgain = (error: unknown): Unsupported => ({
  status: 'unsupported',
  edit: null,
  reason: `The file can be read, and could not be locked again as it is: ${error instanceof Error ? error.message : String(error)}.`,
})

async function decrypted(bytes: Uint8Array, password: string) {
  try {
    return await decryptDocument(bytes, password)
  } catch (error) {
    if (!(error instanceof WrongPasswordError)) throw error
    return decryptDocument(bytes, password.normalize('NFKC'))
  }
}

/** The password opened the file already, and so an error here is about its lock. */
export async function unlock(
  source: Uint8Array,
  password: string,
): Promise<UnlockedPdf | LockedForEdits | Unsupported> {
  if (!(await isLocked(source))) return { bytes: source, lockAsBefore: async (edited) => edited }
  try {
    const { bytes, protection, unlockedAs, permissions } = await decrypted(source, password)
    if (unlockedAs !== 'owner' && !permissions.modifying) return NEEDS_OWNER
    return { bytes, lockAsBefore: (edited) => lockAgain(edited, protection!) }
  } catch (error) {
    return notLockedAgain(error)
  }
}
