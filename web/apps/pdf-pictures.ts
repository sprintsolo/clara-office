import { PDF_CHANNELS, type ExportImagesRequest } from '../../apps/pdf/src/shared/ipc'
import { ipcMain, wrapHandler } from '../runtime/electron-main'
import { handOverTogether, type Outcome } from '../runtime/host'
import { readFileSync } from '../runtime/node/fs'
import { MAY_EXPORT_PICTURES } from '../runtime/pdf-channels'
import { shownPdf } from './pdf-document'
import { CannotUnlockError, unlockedForNewFile } from './pdf-unlocked-file'

export interface MayExportPictures {
  may: boolean
  error?: string
}
ipcMain.handle(MAY_EXPORT_PICTURES, async (_event, goOn): Promise<MayExportPictures> => {
  try {
    const shown = readFileSync(shownPdf().path) as Uint8Array
    return { may: (await unlockedForNewFile(shown, goOn as string)) !== null }
  } catch (error) {
    if (error instanceof CannotUnlockError)
      return { may: false, error: 'the lock of this PDF cannot be taken off' }
    return { may: false, error: error instanceof Error ? error.message : String(error) }
  }
})

export function handOverPicturesTogether(): void {
  wrapHandler(
    PDF_CHANNELS.exportImages,
    (exportImages) => (event, request) =>
      handOverTogether(
        async () => (await exportImages(event, request)) as Outcome,
        () => (request as ExportImagesRequest).baseName,
      ),
  )
}
