import type { WebContents } from 'electron'
import { installSheetsMenu } from '../../apps/sheets/src/main/sheets-main'
import { IPC_CHANNELS } from '../../apps/sheets/src/shared/ipc-channels'
import '../runtime/application-menu'

/** A page cannot write a PDF file, but the browser's print dialog can. */
function exportPdfThroughThePrintDialog(view: WebContents): void {
  const send = view.send.bind(view)
  view.send = (channel, ...args) =>
    channel === IPC_CHANNELS.menuAction && args[0] === 'export-pdf'
      ? send(channel, 'print')
      : send(channel, ...args)
}

export function showSheetsMenu(view: WebContents): void {
  exportPdfThroughThePrintDialog(view)
  installSheetsMenu()
}
