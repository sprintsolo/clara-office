import { getUiLang } from '@genoffice/i18n'
import { isLocked } from '../pdf/lock'
import { dialog } from '../runtime/electron-main'
import { isViewing } from '../runtime/host'
import { fetchWasm } from '../runtime/pdf-wasm'
import { decryptDocument } from '../runtime/stub/pdf-crypt'
import { PDF_MENU_LABELS } from './pdf-menu-labels'
import { passwordOfShownPdf } from './pdf-password'
import { UNLOCKED_FILE_LABELS } from './pdf-unlocked-file-labels'

export class CannotUnlockError extends Error {}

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

/**
 * The contents of the shown PDF for a new file without its password, or `null` when the owner forbids copying or the
 * person decides against it. `goOn` is the text of the button that makes the file.
 */
export async function unlockedForNewFile(
  pdf: Uint8Array,
  goOn: string,
): Promise<Uint8Array | null> {
  if (!(await isLocked(pdf))) return pdf
  await fetchWasm()
  const { bytes, unlockedAs, permissions } = await decryptDocument(
    pdf,
    passwordOfShownPdf() ?? '',
  ).catch((cause: unknown) => {
    throw new CannotUnlockError(String(cause), { cause })
  })
  if (unlockedAs === 'user' && !permissions.copying) {
    await sayCopyForbidden()
    return null
  }
  return (await mayLosePassword(goOn)) ? bytes : null
}
