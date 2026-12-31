import { pdfIsDirty, requestPdfClose } from '../../apps/pdf/src/main/pdf-main'
import { PDF_CHANNELS } from '../../apps/pdf/src/shared/ipc'
import { dialog, eventFrom, ipcMain, post } from '../runtime/electron-main'
import { betweenCommandsOfAgents, replaceDocument, replaceView } from '../runtime/host'
import { readFileSync } from '../runtime/node/fs'
import { oneAtATime } from '../runtime/one-at-a-time'
import { askAboutEdits, discard, openDroppedFiles } from '../runtime/open-files'
import {
  CAN_PDF_BE_READ,
  IS_TEXT_LEFT,
  PDF_CAN_BE_READ,
  SHOW_ANOTHER_PDF,
} from '../runtime/pdf-channels'
import { filesOf } from './office-open'
import { shownPdf, showPdf } from './pdf-document'
import { handOverShownPdf, isAheadOfApplication } from './pdf-kept-writes'

const pdfs = filesOf('PDF', ['pdf'])

const canBeRead = (path: string) =>
  new Promise<boolean>((resolve) => {
    ipcMain.once(PDF_CAN_BE_READ, (_event, answer: boolean) => resolve(answer))
    post({ type: 'event', channel: CAN_PDF_BE_READ, args: [readFileSync(path)] })
  })

function putInPlaceOfShown(path: string): void {
  const { view, path: former } = shownPdf()
  replaceView(showPdf(path))
  view.destroy()
  discard(former)
  replaceDocument(path)
  post({ type: 'event', channel: SHOW_ANOTHER_PDF, args: [] })
}

let isTextLeft = false
ipcMain.on(IS_TEXT_LEFT, (_event, isLeft: boolean) => void (isTextLeft = isLeft))

/** GenOffice asks only about edits that its page has reported. */
function mayBeReplaced(): Promise<boolean> {
  const { view } = shownPdf()
  if (pdfIsDirty(view.id) || !isAheadOfApplication()) return requestPdfClose(view)
  const report = (isDirty: boolean) =>
    ipcMain.emit(PDF_CHANNELS.dirtyChanged, eventFrom(view), isDirty)
  report(true)
  const answer = requestPdfClose(view)
  report(false)
  return answer
}

const openPdf = oneAtATime(async (path: string) => {
  if (!pdfs.acceptOrRefuse(path)) return discard(path)
  if (!(await canBeRead(path))) {
    pdfs.refuseBecauseOf(path, new Error('PDF.js cannot read it'))
    return discard(path)
  }
  await betweenCommandsOfAgents(async () => {
    const { mayGoOn, answer } = await askAboutEdits(mayBeReplaced)
    const isSaved = async () => !isTextLeft && (await handOverShownPdf())
    if (mayGoOn && (answer !== 'save' || (await isSaved()))) return putInPlaceOfShown(path)
    if (answer === 'save') pdfs.sayNotSaved(path)
    discard(path)
  })
})

export async function pickPdf(): Promise<void> {
  const { filePaths } = await dialog.showOpenDialog({
    filters: [{ name: 'PDF', extensions: ['pdf'] }],
  })
  if (filePaths[0]) await openPdf(filePaths[0])
}

export const openDroppedPdfs = (): void =>
  openDroppedFiles(pdfs.isOwn, (_event, path) => openPdf(path), pdfs)
