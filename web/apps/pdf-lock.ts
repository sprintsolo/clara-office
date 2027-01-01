import { getUiLang } from '@genoffice/i18n'
import { createPdfView } from '../../apps/pdf/src/main/pdf-main'
import { PDF_CHANNELS } from '../../apps/pdf/src/shared/ipc'
import { dialog, ipcMain, wrapHandler } from '../runtime/electron-main'
import { placeFile, readFileSync, rmSync, statSync } from '../runtime/node/fs'
import type { ProtectionProblem } from '../pdf/protection-problem'
import { MAY_PRINT, PROTECTION_IS_REFUSED } from '../runtime/pdf-channels'
import { decryptDocument } from '../runtime/stub/pdf-crypt'
import { shownPdf, type PdfView } from './pdf-document'
import { PDF_MENU_LABELS } from './pdf-menu-labels'
import { checkedLock, isClosedToPrinting, passwordOfShownPdf, type LockCheck } from './pdf-password'

export function followLockChecks(): void {
  wrapHandler(PDF_CHANNELS.checkPdfPassword, (check) => async (event, path, password) => {
    const lock = (await check(event, path, password)) as LockCheck
    if (path === shownPdf().path) checkedLock(password as string, lock)
    return lock
  })
}

ipcMain.on(PROTECTION_IS_REFUSED, (_event, kind: ProtectionProblem['kind']) => {
  const labels = PDF_MENU_LABELS[getUiLang()]
  if (kind === 'tooLong') dialog.showErrorBox(labels.passwordTooLong, labels.passwordTooLongDetail)
  else if (kind === 'limitsNobody')
    dialog.showErrorBox(labels.limitsNobody, labels.limitsNobodyDetail)
  else dialog.showErrorBox(labels.passwordNotTyped, labels.passwordNotTypedDetail)
})

ipcMain.handle(MAY_PRINT, () => {
  if (!isClosedToPrinting()) return true
  const { cannotPrint, cannotPrintDetail } = PDF_MENU_LABELS[getUiLang()]
  dialog.showErrorBox(cannotPrint, cannotPrintDetail)
  return false
})

const READ_FROM_FILE = [
  PDF_CHANNELS.validateTextEdits,
  PDF_CHANNELS.listPageImages,
  PDF_CHANNELS.pageImagePng,
  PDF_CHANNELS.pagePreviewPng,
  PDF_CHANNELS.savedStampPicture,
  PDF_CHANNELS.listStaticFormFills,
  PDF_CHANNELS.surveyPages,
  PDF_CHANNELS.compareReadOpen,
]

interface UnlockedCopy {
  of: string
  path: string
  reader: Promise<PdfView>
}
let copy: UnlockedCopy | undefined
let copies = 0

async function placeUnlockedCopy(from: string, password: string, to: string): Promise<PdfView> {
  const { bytes } = await decryptDocument(readFileSync(from) as Uint8Array, password)
  placeFile(to, bytes)
  return createPdfView(to).webContents as PdfView
}

function discard({ path, reader }: UnlockedCopy): void {
  reader.then(
    (view) => {
      view.destroy()
      rmSync(path)
    },
    () => {},
  )
}

function unlockedCopy(from: string, password: string): UnlockedCopy {
  const { size, mtimeMs } = statSync(from)!
  const of = JSON.stringify([shownPdf().view.id, size, mtimeMs, password])
  if (copy?.of === of) return copy
  if (copy) discard(copy)
  const path = `/tmp/unlocked-${++copies}.pdf`
  const made: UnlockedCopy = { of, path, reader: placeUnlockedCopy(from, password, path) }
  made.reader.catch(() => {
    if (copy === made) copy = undefined
  })
  return (copy = made)
}

/** GenOffice looks into the file for these without the password, or with PDFium, which does not know each lock. */
export function readUnlockedCopies(): void {
  for (const channel of READ_FROM_FILE)
    wrapHandler(channel, (read) => async (event, request, ...rest) => {
      const path = request instanceof Object ? (request as { path: unknown }).path : request
      const password = passwordOfShownPdf()
      if (password === null || path !== shownPdf().path) return read(event, request, ...rest)
      const unlocked = unlockedCopy(path, password)
      return read(
        { ...(event as object), sender: await unlocked.reader },
        request instanceof Object ? { ...request, path: unlocked.path } : unlocked.path,
      )
    })
}

export async function readShownPdf(): Promise<Uint8Array> {
  const { path } = shownPdf()
  const password = passwordOfShownPdf()
  if (password === null) return readFileSync(path) as Uint8Array
  const unlocked = unlockedCopy(path, password)
  await unlocked.reader
  return readFileSync(unlocked.path) as Uint8Array
}
