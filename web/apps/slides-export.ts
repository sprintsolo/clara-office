import { zipSync } from 'fflate'
import {
  buildPdfExportHtml,
  exportPageWidthIn,
  PDF_EXPORT_HEIGHT_IN,
} from '../../apps/slides/src/main/pdf-export'
import type {
  ExportImagesOp,
  ExportImagesResult,
  ExportPdfOp,
} from '../../apps/slides/src/shared/ipc'
import { app, moveToPageAndStore, ipcMain, wrapHandler } from '../runtime/electron-main'
import { WORK } from '../runtime/host'
import { mkdtempSync, readFileSync, rmSync } from '../runtime/node/fs'
import { tmpdir } from '../runtime/node/os'
import { basename } from '../runtime/node/path'
import { SLIDES_PDF_HTML } from './slides-pdf-html'

ipcMain.handle(SLIDES_PDF_HTML, (_event, op) => {
  const { pages, widthPx, heightPx, links, fontCss } = op as ExportPdfOp
  const width = exportPageWidthIn(widthPx, heightPx)
  return buildPdfExportHtml(pages, width, PDF_EXPORT_HEIGHT_IN, links, fontCss)
})

export function handOverPicturesAsOneFile(): void {
  wrapHandler(
    'slides:pick-export-dir',
    () => () => (app.language.startsWith('ko') ? '다운로드' : 'Downloads'),
  )
  /** Of several downloads in a row a browser lets the first through and holds the others back until the user agrees. */
  wrapHandler('slides:export-images', (exportImages) => async (event, request) => {
    const op = request as ExportImagesOp
    if (op.pngsBase64.length === 1) return exportImages(event, { ...op, dir: WORK })
    const folder = mkdtempSync(`${tmpdir()}/pictures-`)
    try {
      const result = (await exportImages(event, { ...op, dir: folder })) as ExportImagesResult
      if (!result.ok || !result.paths) return result
      const pictures = result.paths.map((path) => [
        basename(path),
        readFileSync(path) as Uint8Array,
      ])
      const bytes = zipSync(Object.fromEntries(pictures), { level: 0 })
      await moveToPageAndStore({ kind: 'export', name: `${op.baseName}.zip`, bytes })
      return result
    } finally {
      rmSync(folder, { recursive: true })
    }
  })
}
