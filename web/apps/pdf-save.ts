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
import { isLocked } from '../pdf/lock'
import { copyFileSync, readFileSync, rmSync } from '../runtime/node/fs'
import { atomicCopyFile } from '../runtime/stub/atomic-write'
import { moveShownPdf, shownPdf } from './pdf-document'
import { PDF_MENU_LABELS } from './pdf-menu-labels'

export const SAVE_COPY_AS_IT_IS = 'pdf:save-as'
const STAGE = '/tmp/save-as.pdf'

interface Copy {
  path: string
  of: string
  isWritten: boolean
}
let copy: Copy | null = null

function takeNameBack({ path, of }: Copy): void {
  if (shownPdf().path === path) moveShownPdf(of)
}

/** GenOffice drops the versions of earlier saves in a second write, and starts a waiting save as soon as this one is answered. */
async function writeCopy(
  copy: Copy,
  stage: () => ReturnType<typeof savePdfToPath> | void,
): Promise<SavePdfResult> {
  try {
    const skipped = await stage()
    await atomicCopyFile(STAGE, copy.path)
    copy.isWritten = true
    return { ok: true, ...skipped }
  } catch (error) {
    takeNameBack(copy)
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  } finally {
    rmSync(STAGE, { force: true })
  }
}

export function saveCopiesUnderTheirName(): void {
  wrapHandler(PDF_CHANNELS.save, (save) => async (event, given) => {
    const request = given as SavePdfRequest
    const { path } = request
    return path === copy?.path
      ? writeCopy(copy, () => savePdfToPath(path, STAGE, request))
      : save(event, request)
  })
  ipcMain.handle(SAVE_COPY_AS_IT_IS, () => {
    const { path } = copy!
    return writeCopy(copy!, () =>
      isLocked(readFileSync(path) as Uint8Array)
        ? copyFileSync(path, STAGE)
        : savePdfToPath(path, STAGE, {
            path,
            markups: [],
            drawings: [],
            formValues: [],
            stamps: [],
          }),
    )
  })
}

async function writeWithEdits(target: Copy): Promise<boolean> {
  const { view } = shownPdf()
  copy = target
  try {
    if (pdfIsDirty(view.id) && !(await flushPdfSave(view, true))) return false
    if (target.isWritten) return true
    const result = (await invoke(view, SAVE_COPY_AS_IT_IS, [])) as SavePdfResult
    if (!result.ok) dialog.showErrorBox(PDF_MENU_LABELS[getUiLang()].saveAsFailed, result.error)
    return result.ok
  } finally {
    copy = null
  }
}

let isSavingAs = false
export async function savePdfAs(): Promise<void> {
  if (isSavingAs) return
  isSavingAs = true
  const { view } = shownPdf()
  setPdfSaveAsInFlight(view, true)
  try {
    const { filePath } = await dialog.showSaveDialog({
      defaultPath: shownPdf().path,
      filters: [{ name: 'PDF', extensions: ['pdf'] }],
    })
    if (!filePath) return
    await untilSavesEnd()
    const target = { path: filePath, of: shownPdf().path, isWritten: false }
    moveShownPdf(filePath)
    if (!(await writeWithEdits(target))) takeNameBack(target)
  } finally {
    isSavingAs = false
    setPdfSaveAsInFlight(view, false)
  }
}
