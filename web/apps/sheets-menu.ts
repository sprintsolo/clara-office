import { installSheetsMenu } from '../../apps/sheets/src/main/sheets-main'
import { hideEntries } from '../runtime/application-menu'

hideEntries('settings', 'minimize', 'closeWindow')

export const showSheetsMenu = installSheetsMenu
