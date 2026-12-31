import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { DOC_OPTS } from '../../apps/pdf/src/renderer/view-config'
import { ipcRenderer } from '../runtime/electron-renderer'
import { CAN_PDF_BE_READ, PDF_CAN_BE_READ } from '../runtime/pdf-channels'

async function canBeRead(data: Uint8Array): Promise<boolean> {
  const task = getDocument({ data, ...DOC_OPTS })
  try {
    const document = await task.promise
    await document.getPage(1)
    return true
  } catch (error) {
    return error instanceof Error && error.name === 'PasswordException'
  } finally {
    await task.destroy()
  }
}

export function answerWhetherPdfCanBeRead(): void {
  ipcRenderer.on(CAN_PDF_BE_READ, async (_event: unknown, data: Uint8Array) =>
    ipcRenderer.send(PDF_CAN_BE_READ, await canBeRead(data)),
  )
}
