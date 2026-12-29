import {
  buildPdfExportHtml,
  exportPageWidthIn,
  PDF_EXPORT_HEIGHT_IN,
} from '../../apps/slides/src/main/pdf-export'
import type { ExportImagesOp, ExportPdfOp } from '../../apps/slides/src/shared/ipc'
import { app, ipcMain, wrapHandler } from '../runtime/electron-main'
import { handOverTogether, isEmbedded, WORK, type Outcome } from '../runtime/host'
import { SLIDES_PDF_HTML } from './slides-pdf-html'

ipcMain.handle(SLIDES_PDF_HTML, (_event, op) => {
  const { pages, widthPx, heightPx, links, fontCss } = op as ExportPdfOp
  const width = exportPageWidthIn(widthPx, heightPx)
  return buildPdfExportHtml(pages, width, PDF_EXPORT_HEIGHT_IN, links, fontCss)
})

const PLACES = {
  en: { downloads: 'Downloads', application: 'the application' },
  ko: { downloads: '다운로드', application: '앱' },
}

export function handOverPicturesTogether(): void {
  wrapHandler('slides:pick-export-dir', () => () => {
    const places = app.language.startsWith('ko') ? PLACES.ko : PLACES.en
    return isEmbedded() ? places.application : places.downloads
  })
  wrapHandler('slides:export-images', (exportImages) => (event, request) => {
    const op = request as ExportImagesOp
    return handOverTogether(
      async () => (await exportImages(event, { ...op, dir: WORK })) as Outcome,
      () => op.baseName,
    )
  })
}
