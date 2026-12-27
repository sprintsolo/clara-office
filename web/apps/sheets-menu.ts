import { installSheetsMenu } from '../../apps/sheets/src/main/sheets-main'
import { hideEntries, hideEntryWithKey } from '../runtime/application-menu'
import { isEmbedded } from '../runtime/host'

hideEntries('settings', 'minimize', 'closeWindow')

export function showSheetsMenu(): void {
  if (isEmbedded()) hideEntryWithKey('CmdOrCtrl+O')
  installSheetsMenu()
}
