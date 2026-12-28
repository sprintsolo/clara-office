import { installSheetsMenu } from '../../apps/sheets/src/main/sheets-main'
import { greyWhileViewing, hideEntries, hideEntryWithKey } from '../runtime/application-menu'
import { isEmbedded } from '../runtime/host'

hideEntries('settings', 'minimize', 'closeWindow', 'nameWithAi')

const UNDO_AND_REDO = ['CmdOrCtrl+Z', 'Shift+CmdOrCtrl+Z']
greyWhileViewing(
  ({ role, accelerator = '' }) =>
    role === 'cut' || role === 'paste' || UNDO_AND_REDO.includes(accelerator),
)

export function showSheetsMenu(): void {
  if (isEmbedded()) hideEntryWithKey('CmdOrCtrl+O')
  installSheetsMenu()
}
