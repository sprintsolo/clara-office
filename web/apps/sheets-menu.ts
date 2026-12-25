import type { WebContents } from 'electron'
import { installSheetsMenu } from '../../apps/sheets/src/main/sheets-main'
import { IPC_CHANNELS } from '../../apps/sheets/src/shared/ipc-channels'
import { hideEntries } from '../runtime/application-menu'

hideEntries('settings', 'minimize', 'closeWindow')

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
