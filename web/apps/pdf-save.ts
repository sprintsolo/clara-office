import { getUiLang } from '@genoffice/i18n'
import { flushPdfSave, pdfIsDirty, setPdfSaveAsInFlight } from '../../apps/pdf/src/main/pdf-main'
import {
  PDF_CHANNELS,
  type SavePdfRequest,
  type SavePdfResult,
} from '../../apps/pdf/src/shared/ipc'
import {
  dialog,
  invoke,
  ipcMain,
  untilCallsInProgressEnd,
  wrapHandler,
  wrapHandlers,
} from '../runtime/electron-main'
import { makeDirs } from '../runtime/fs-tree'
import { untilSavesEnd, WORK } from '../runtime/host'
import { isLocked } from '../pdf/lock'
import { copyFileSync, readFileSync, rmSync } from '../runtime/node/fs'
import { basename } from '../runtime/node/path'
import { RENAME } from '../runtime/protocol'
import { atomicCopyFile } from '../runtime/stub/atomic-write'
import { savePdfToPath } from '../runtime/stub/pdf-save-pdf'
import { moveShownPdf, shownPdf } from './pdf-document'
import { applicationHasShownPdf } from './pdf-kept-writes'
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
  stage: () => Promise<Awaited<ReturnType<typeof savePdfToPath>> | void>,
): Promise<SavePdfResult> {
  try {
    const skipped = await stage()
    await atomicCopyFile(STAGE, copy.path)
    copy.isWritten = true
    applicationHasShownPdf()
    return { ok: true, ...skipped }
  } catch (error) {
    takeNameBack(copy)
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  } finally {
    rmSync(STAGE, { force: true })
  }
}

/** GenOffice removes what is redacted for good, and only after the person agreed to save that. */
let redacted: string | null = null
async function writeRedacted(target: string, write: () => unknown): Promise<unknown> {
  redacted = target
  try {
    const result = (await write()) as SavePdfResult
    if (result.ok) applicationHasShownPdf()
    else dialog.showErrorBox(PDF_MENU_LABELS[getUiLang()].saveAsFailed, result.error)
    return result
  } finally {
    redacted = null
  }
}
export const isHandedOverAtOnce = (path: string): boolean =>
  path === redacted || path === copy?.path

const EXPORTS: string[] = [PDF_CHANNELS.exportAttachment, PDF_CHANNELS.reduceFileSize]
const FOLDER_OF_EXPORTS = `${WORK}/exports`
let exportsInProgress = 0
const { showSaveDialog } = dialog
dialog.showSaveDialog = async (...args) => {
  const chosen = await showSaveDialog(...args)
  if (!exportsInProgress || chosen.filePath !== shownPdf().path) return chosen
  makeDirs(FOLDER_OF_EXPORTS)
  return { ...chosen, filePath: `${FOLDER_OF_EXPORTS}/${basename(chosen.filePath)}` }
}
export function exportBesideTheDocument(): void {
  wrapHandlers(
    (channel) => EXPORTS.includes(channel),
    (_channel, handler) =>
      async (...args) => {
        exportsInProgress++
        try {
          return await handler(...args)
        } finally {
          exportsInProgress--
        }
      },
  )
}

export function saveCopiesUnderTheirName(): void {
  wrapHandler(PDF_CHANNELS.save, (save) => async (event, given) => {
    const request = given as SavePdfRequest
    const { path, targetPath, redactions } = request
    const write = () => save(event, request)
    if (path === copy?.path) return writeCopy(copy, () => savePdfToPath(path, STAGE, request))
    return redactions ? writeRedacted(targetPath ?? path, write) : write()
  })
  ipcMain.handle(SAVE_COPY_AS_IT_IS, () => {
    const { path } = copy!
    return writeCopy(copy!, async () =>
      (await isLocked(readFileSync(path) as Uint8Array))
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

let copying: Promise<unknown> = Promise.resolve()
const EDITS_WRITTEN_AT_ONCE: string[] = [
  PDF_CHANNELS.insertBlankPage,
  PDF_CHANNELS.insertPdf,
  PDF_CHANNELS.replacePages,
  PDF_CHANNELS.cropPages,
  PDF_CHANNELS.setPageSize,
  PDF_CHANNELS.mergePages,
  PDF_CHANNELS.splitPages,
  PDF_CHANNELS.restoreFile,
]
const isWrittenAtOnce = (channel: string): boolean => EDITS_WRITTEN_AT_ONCE.includes(channel)
export function keepNameWhilePagesChange(): void {
  wrapHandlers(isWrittenAtOnce, (_channel, handler) => async (...args) => {
    await copying
    return handler(...args)
  })
  wrapHandler(RENAME, (rename) => async (...args) => {
    await untilCallsInProgressEnd(isWrittenAtOnce)
    return rename(...args)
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

async function storeCopy(target: Copy): Promise<void> {
  moveShownPdf(target.path)
  if (!(await writeWithEdits(target))) takeNameBack(target)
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
    await untilCallsInProgressEnd(isWrittenAtOnce)
    await untilSavesEnd()
    const stored = storeCopy({ path: filePath, of: shownPdf().path, isWritten: false })
    copying = stored.catch(() => {})
    await stored
  } finally {
    isSavingAs = false
    setPdfSaveAsInFlight(view, false)
  }
}
