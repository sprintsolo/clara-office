import { atomicCopyFile } from '@genoffice/electron-utils/atomic-write'
import { getUiLang } from '@genoffice/i18n'
import { flushPdfSave, pdfIsDirty, setPdfSaveAsInFlight } from '../../apps/pdf/src/main/pdf-main'
import { savePdfToPath } from '../../apps/pdf/src/main/save-pdf'
import {
  PDF_CHANNELS,
  type SavePdfRequest,
  type SavePdfResult,
} from '../../apps/pdf/src/shared/ipc'
import { dialog, invoke, ipcMain, wrapHandler } from '../runtime/electron-main'
import { untilSavesEnd } from '../runtime/host'
import { rmSync } from '../runtime/node/fs'
import { moveShownPdf, shownPdf } from './pdf-document'
import { PDF_MENU_LABELS } from './pdf-menu-labels'

const SAVE_COPY_AS_IT_IS = 'pdf:save-as'
const STAGE = '/tmp/save-as.pdf'

let copy: { path: string; isWritten: boolean } | null = null

/** GenOffice leaves the versions of earlier saves out of a copy. It does so in a second write, and a copy is handed over once. */
async function writeCopy(path: string, request: SavePdfRequest): Promise<SavePdfResult> {
  try {
    const skipped = await savePdfToPath(path, STAGE, request)
    await atomicCopyFile(STAGE, path)
    copy!.isWritten = true
    return { ok: true, ...skipped }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  } finally {
    rmSync(STAGE, { force: true })
  }
}

export function saveCopiesUnderTheirName(): void {
  wrapHandler(PDF_CHANNELS.save, (save) => async (event, given) => {
    const request = given as SavePdfRequest
    if (copy && request.path === copy.path) return writeCopy(copy.path, request)
    const result = (await save(event, request)) as SavePdfResult
    if (result.ok) setPdfSaveAsInFlight(shownPdf().view, false)
    return result
  })
  ipcMain.handle(SAVE_COPY_AS_IT_IS, () =>
    writeCopy(copy!.path, {
      path: copy!.path,
      markups: [],
      drawings: [],
      formValues: [],
      stamps: [],
    }),
  )
}

async function writeWithEdits(path: string): Promise<boolean> {
  const { view } = shownPdf()
  copy = { path, isWritten: false }
  try {
    if (pdfIsDirty(view.id) && !(await flushPdfSave(view, true))) return false
    if (copy.isWritten) return true
    const result = (await invoke(view, SAVE_COPY_AS_IT_IS, [])) as SavePdfResult
    if (!result.ok) dialog.showErrorBox(PDF_MENU_LABELS[getUiLang()].saveAsFailed, result.error)
    return result.ok
  } finally {
    copy = null
  }
}

/**
 * GenOffice writes a copy and opens it in another tab. Here the document takes the new name before it is saved, so its
 * edits are saved as always, and the old name comes back when that fails.
 * AutoSave stays held back then: it would write the edits over the document that the person wanted to keep.
 */
export async function savePdfAs(): Promise<void> {
  const { view, path } = shownPdf()
  if (copy) return
  setPdfSaveAsInFlight(view, true)
  const { filePath } = await dialog.showSaveDialog({
    defaultPath: path,
    filters: [{ name: 'PDF', extensions: ['pdf'] }],
  })
  if (filePath) {
    await untilSavesEnd()
    moveShownPdf(filePath)
    if (!(await writeWithEdits(filePath))) return moveShownPdf(path)
  }
  setPdfSaveAsInFlight(view, false)
}
