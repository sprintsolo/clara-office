import { aboutMenuItem, appMenuLabels, editMenuTemplate } from '@genoffice/electron-utils'
import { getUiLang } from '@genoffice/i18n'
import { flushPdfSave, sendPdfPrintRequest } from '../../apps/pdf/src/main/pdf-main'
import '../runtime/application-menu'
import { Menu, post } from '../runtime/electron-main'
import { isEmbedded, isViewing } from '../runtime/host'
import { FINISH_SAVE, OPEN_EMPTY_PDF } from '../runtime/pdf-channels'
import { convertPdf } from './pdf-convert'
import { shownPdf } from './pdf-document'
import { PDF_MENU_LABELS } from './pdf-menu-labels'
import { askForOwnerPassword, pickPdf } from './pdf-open'
import { isOpenedByUser } from './pdf-password'
import { savePdfAs } from './pdf-save'

type Template = Parameters<typeof Menu.buildFromTemplate>[0]

const openEmptyPdfInNewTab = () => post({ type: 'event', channel: OPEN_EMPTY_PDF, args: [] })

async function savePdf(): Promise<void> {
  if (await flushPdfSave(shownPdf().view)) post({ type: 'event', channel: FINISH_SAVE, args: [] })
}

export function drawPdfMenu(): void {
  const labels = PDF_MENU_LABELS[getUiLang()]
  const ofApplication = appMenuLabels(getUiLang())
  const anotherDocument: Template = [
    { label: labels.create, accelerator: 'CmdOrCtrl+N', click: openEmptyPdfInNewTab },
    { label: labels.open, accelerator: 'CmdOrCtrl+O', click: () => void pickPdf() },
    { type: 'separator' },
  ]
  const ownerPassword: Template = [
    { label: labels.ownerPassword, click: askForOwnerPassword },
    { type: 'separator' },
  ]
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      {
        label: labels.file,
        submenu: [
          ...(isEmbedded() ? [] : anotherDocument),
          {
            label: labels.save,
            accelerator: 'CmdOrCtrl+S',
            click: () => void savePdf(),
          },
          {
            label: labels.saveAs,
            accelerator: 'CmdOrCtrl+Shift+S',
            click: () => void savePdfAs(),
          },
          { type: 'separator' },
          { label: labels.exportAsWord, click: () => void convertPdf('docx') },
          { label: labels.exportAsPowerPoint, click: () => void convertPdf('pptx') },
          { label: labels.exportAsExcel, click: () => void convertPdf('xlsx') },
          { type: 'separator' },
          ...(isOpenedByUser() && !isViewing() ? ownerPassword : []),
          {
            label: labels.print,
            accelerator: 'CmdOrCtrl+P',
            click: () => sendPdfPrintRequest(shownPdf().view),
          },
        ],
      },
      editMenuTemplate('linux', ofApplication),
      { label: ofApplication.help, submenu: [aboutMenuItem(ofApplication)] },
    ] as Template),
  )
}
