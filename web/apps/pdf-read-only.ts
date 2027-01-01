import { pdfIsDirty } from '../../apps/pdf/src/main/pdf-main'
import { PDF_CHANNELS } from '../../apps/pdf/src/shared/ipc'
import { dialog, wrapHandlers } from '../runtime/electron-main'
import { isViewing } from '../runtime/host'
import {
  IS_PASSWORD_OF_COMPARED,
  IS_PASSWORD_OF_OWNER,
  LETTERS_OF_PAGES,
  MAY_EXPORT_PICTURES,
  MAY_OPEN_AGAIN,
  MAY_PRINT,
  MAY_RECOGNIZE,
  SAVE_TO_APPLICATION,
} from '../runtime/pdf-channels'
import { shownPdf } from './pdf-document'
import { isClosedToChanges } from './pdf-password'
import { SAVE_COPY_AS_IT_IS } from './pdf-save'

const REQUESTS_THAT_READ: string[] = [
  PDF_CHANNELS.consumePending,
  PDF_CHANNELS.readFile,
  PDF_CHANNELS.readFileChunk,
  PDF_CHANNELS.decryptPdf,
  PDF_CHANNELS.checkPdfPassword,
  PDF_CHANNELS.fileHasXfaMarker,
  PDF_CHANNELS.isUntitled,
  PDF_CHANNELS.getUsername,
  PDF_CHANNELS.getDefaultZoom,
  PDF_CHANNELS.validateTextEdits,
  PDF_CHANNELS.listEditFonts,
  PDF_CHANNELS.listFontFamilies,
  PDF_CHANNELS.canDrawText,
  PDF_CHANNELS.listPageImages,
  PDF_CHANNELS.listStaticFormFills,
  PDF_CHANNELS.listDigitalSignatures,
  PDF_CHANNELS.listSignatures,
  PDF_CHANNELS.surveyPages,
  PDF_CHANNELS.collectGarbage,
  PDF_CHANNELS.ocrPage,
  PDF_CHANNELS.pageImagePng,
  PDF_CHANNELS.pagePreviewPng,
  PDF_CHANNELS.savedStampPicture,
  PDF_CHANNELS.compareReadPdf,
  PDF_CHANNELS.compareReadOpen,
  PDF_CHANNELS.dropSnapshots,
  PDF_CHANNELS.exportAttachment,
  PDF_CHANNELS.exportImages,
  PDF_CHANNELS.convertOffice,
  PDF_CHANNELS.saveImposedPdf,
  PDF_CHANNELS.print,
  PDF_CHANNELS.printFile,
  PDF_CHANNELS.printImposed,
  PDF_CHANNELS.imposePrint,
  PDF_CHANNELS.releasePrintSheets,
  PDF_CHANNELS.paperSizes,
  PDF_CHANNELS.printers,
  PDF_CHANNELS.printerDuplex,
  PDF_CHANNELS.printerOptions,
  SAVE_COPY_AS_IT_IS,
  SAVE_TO_APPLICATION,
  IS_PASSWORD_OF_COMPARED,
  IS_PASSWORD_OF_OWNER,
  LETTERS_OF_PAGES,
  MAY_EXPORT_PICTURES,
  MAY_OPEN_AGAIN,
  MAY_PRINT,
  MAY_RECOGNIZE,
]
const REFUSAL = 'the document is open for viewing only, so it cannot be changed or saved'

export const isReadOnly = (): boolean => isViewing() || isClosedToChanges()

let hasEarlierEdits = false
let wasReadOnly = false
export function noteEditsBeforeReadOnly(): void {
  if (isReadOnly() !== wasReadOnly) hasEarlierEdits = !wasReadOnly && pdfIsDirty(shownPdf().view.id)
  wasReadOnly = isReadOnly()
}
const savesEarlierEdits = (channel: string): boolean =>
  channel === PDF_CHANNELS.save && (hasEarlierEdits &&= pdfIsDirty(shownPdf().view.id))

const { showOpenDialog } = dialog
/** GenOffice asks for the file of an edit when the request has already begun. */
dialog.showOpenDialog = async (...args) => {
  const couldChange = !isReadOnly()
  const chosen = await showOpenDialog(...args)
  return couldChange && isReadOnly() ? { canceled: true, filePaths: [] } : chosen
}

export function refuseChangesWhileReadOnly(): void {
  wrapHandlers(
    (channel) => channel.startsWith('pdf:') && !REQUESTS_THAT_READ.includes(channel),
    (channel, handler) =>
      (...args) =>
        isReadOnly() && !savesEarlierEdits(channel)
          ? { ok: false, error: REFUSAL, reason: REFUSAL }
          : handler(...args),
  )
}
