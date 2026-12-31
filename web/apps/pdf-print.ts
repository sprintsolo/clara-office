import { ipcRenderer } from '../runtime/electron-renderer'
import { printAndWait } from '../runtime/print'

/** GenOffice has laid the pages out in this page by then. A browser does not tell whether the person printed. */
ipcRenderer.answerInPage('pdf:print', async () => {
  await printAndWait(window)
  return { ok: true }
})
