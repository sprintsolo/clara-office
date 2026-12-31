import { getUiLang } from '@genoffice/i18n'
import { dialog } from '../runtime/electron-main'
import { isViewing } from '../runtime/host'
import { fetchWasm } from '../runtime/pdf-wasm'
import { decryptDocument } from '../runtime/stub/pdf-crypt'
import { PDF_MENU_LABELS } from './pdf-menu-labels'
import { passwordOfShownPdf } from './pdf-password'
import { pdfiumFindsLock } from './pdf-pdfium'
import { UNLOCKED_FILE_LABELS } from './pdf-unlocked-file-labels'

export class CannotUnlockError extends Error {}

/**
 * ISO 32000-2, 7.5.5: the trailer has this name in plain text, also when the rest of the file is locked. 7.3.5: each
 * letter of a name can be written as a number.
 */
const NAME_OF_LOCK = /\/(E|#45)(n|#6e)(c|#63)(r|#72)(y|#79)(p|#70)(t|#74)/i
const mayHaveLock = (pdf: Uint8Array) => NAME_OF_LOCK.test(Buffer.from(pdf).toString('latin1'))

const isLockMissed = (pdf: Uint8Array) => pdfiumFindsLock(pdf).catch(() => true)

async function sayCopyForbidden(): Promise<void> {
  const { copyForbidden, needsOwnerPassword } = UNLOCKED_FILE_LABELS[getUiLang()]
  const { file, ownerPassword } = PDF_MENU_LABELS[getUiLang()]
  await dialog.showMessageBox({
    type: 'info',
    message: copyForbidden,
    detail: isViewing() ? needsOwnerPassword : `${needsOwnerPassword}\n${file} > ${ownerPassword}`,
  })
}

async function mayLosePassword(goOn: string): Promise<boolean> {
  const { withoutPassword, withoutPasswordDetail, cancel } = UNLOCKED_FILE_LABELS[getUiLang()]
  const { response } = await dialog.showMessageBox({
    type: 'warning',
    message: withoutPassword,
    detail: withoutPasswordDetail,
    buttons: [cancel, goOn],
    defaultId: 1,
    cancelId: 0,
  })
  return response === 1
}

export async function unlockedForNewFile(
  pdf: Uint8Array,
  goOn: string,
): Promise<Uint8Array | null> {
  if (!mayHaveLock(pdf)) return pdf
  await fetchWasm()
  const { bytes, protection, unlockedAs, permissions } = await decryptDocument(
    pdf,
    passwordOfShownPdf() ?? '',
  ).catch((cause: unknown) => {
    throw new CannotUnlockError(String(cause), { cause })
  })
  if (!protection) {
    if (await isLockMissed(pdf)) throw new CannotUnlockError('the lock was not found')
    return bytes
  }
  if (unlockedAs === 'user' && !permissions.copying) {
    await sayCopyForbidden()
    return null
  }
  return (await mayLosePassword(goOn)) ? bytes : null
}
