import { getUiLang } from '@genoffice/i18n'
import { createPdfView } from '../../apps/pdf/src/main/pdf-main'
import { PDF_CHANNELS } from '../../apps/pdf/src/shared/ipc'
import { dialog, ipcMain, wrapHandler } from '../runtime/electron-main'
import { placeFile, readFileSync, statSync } from '../runtime/node/fs'
import { PASSWORD_IS_TOO_LONG } from '../runtime/pdf-channels'
import { decryptDocument } from '../runtime/stub/pdf-crypt'
import { shownPdf, type PdfView } from './pdf-document'
import { PDF_MENU_LABELS } from './pdf-menu-labels'
import { openedWith, passwordOfShownPdf, type LockCheck } from './pdf-password'

/** GenOffice asks for the lock of a document each time that it reads the document. */
export function rememberPassword(onChange: () => void): void {
  wrapHandler(PDF_CHANNELS.checkPdfPassword, (check) => async (event, path, password) => {
    const lock = (await check(event, path, password)) as LockCheck
    if (lock.ok && path === shownPdf().path) {
      openedWith(password as string, lock)
      onChange()
    }
    return lock
  })
}

ipcMain.on(PASSWORD_IS_TOO_LONG, () => {
  const { passwordTooLong, passwordTooLongDetail } = PDF_MENU_LABELS[getUiLang()]
  dialog.showErrorBox(passwordTooLong, passwordTooLongDetail)
})

const UNLOCKED = '/tmp/unlocked.pdf'
const READ_FROM_FILE = [
  PDF_CHANNELS.validateTextEdits,
  PDF_CHANNELS.listPageImages,
  PDF_CHANNELS.pageImagePng,
  PDF_CHANNELS.pagePreviewPng,
  PDF_CHANNELS.savedStampPicture,
  PDF_CHANNELS.listStaticFormFills,
  PDF_CHANNELS.surveyPages,
]

let reader: PdfView | undefined
let copy: { of: string; isPlaced: Promise<void> } | undefined

async function placeUnlockedCopy(path: string, password: string): Promise<void> {
  const { bytes } = await decryptDocument(readFileSync(path) as Uint8Array, password)
  placeFile(UNLOCKED, bytes)
}

async function readerOfUnlockedCopy(path: string, password: string): Promise<PdfView> {
  const { size, mtimeMs } = statSync(path)!
  const of = JSON.stringify([shownPdf().view.id, size, mtimeMs, password])
  if (copy?.of !== of) copy = { of, isPlaced: placeUnlockedCopy(path, password) }
  try {
    await copy.isPlaced
  } catch (error) {
    copy = undefined
    throw error
  }
  return (reader ??= createPdfView(UNLOCKED).webContents as PdfView)
}

/** GenOffice looks into the file for these without the password. */
export function readUnlockedCopies(): void {
  for (const channel of READ_FROM_FILE)
    wrapHandler(channel, (read) => async (event, request) => {
      const path = request instanceof Object ? (request as { path: unknown }).path : request
      const password = passwordOfShownPdf()
      if (password === null || path !== shownPdf().path) return read(event, request)
      const sender = await readerOfUnlockedCopy(shownPdf().path, password)
      return read(
        { ...(event as object), sender },
        request instanceof Object ? { ...request, path: UNLOCKED } : UNLOCKED,
      )
    })
}
