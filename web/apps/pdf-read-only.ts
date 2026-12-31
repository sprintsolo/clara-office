import { pdfIsDirty } from '../../apps/pdf/src/main/pdf-main'
import { PDF_CHANNELS } from '../../apps/pdf/src/shared/ipc'
import { wrapHandlers } from '../runtime/electron-main'
import { isViewing } from '../runtime/host'
import { shownPdf } from './pdf-document'
import { doesOwnerForbidChanges } from './pdf-password'
import { SAVE_COPY_AS_IT_IS } from './pdf-save'

/** GenOffice adds requests with every version. One that is not named here is refused. */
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
]
const REFUSAL = 'the document is open for viewing only, so it cannot be changed or saved'

/** Whether the document must stay as it is. The page asks the same with `useReadOnly`. */
export const isReadOnly = (): boolean => isViewing() || doesOwnerForbidChanges()

let hasEarlierEdits = false
export async function keepEarlierEdits(id: number, viewing: boolean): Promise<void> {
  hasEarlierEdits = viewing && pdfIsDirty(id)
}
const savesEarlierEdits = (channel: string): boolean =>
  channel === PDF_CHANNELS.save && (hasEarlierEdits &&= pdfIsDirty(shownPdf().view.id))

export function refuseChangesWhileReadOnly(): void {
  wrapHandlers(
    (channel) => channel.startsWith('pdf:') && !REQUESTS_THAT_READ.includes(channel),
    (channel, handler) =>
      (...args) =>
        isReadOnly() && !savesEarlierEdits(channel)
          ? { ok: false, error: REFUSAL }
          : handler(...args),
  )
}
