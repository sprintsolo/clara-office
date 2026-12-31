import { PDF_CHANNELS, type ExportImagesRequest } from '../../apps/pdf/src/shared/ipc'
import { ipcMain, wrapHandler } from '../runtime/electron-main'
import { handOverTogether, type Outcome } from '../runtime/host'
import { readFileSync } from '../runtime/node/fs'
import { MAY_EXPORT_PICTURES } from '../runtime/pdf-channels'
import { shownPdf } from './pdf-document'
import { unlockedForNewFile } from './pdf-unlocked-file'

ipcMain.handle(MAY_EXPORT_PICTURES, async (_event, goOn) => {
  const shown = readFileSync(shownPdf().path) as Uint8Array
  return (await unlockedForNewFile(shown, goOn as string)) !== null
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
