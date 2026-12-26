import * as original from '../../../apps/sheets/src/renderer/save-actions'
import { IPC_CHANNELS } from '../../../apps/sheets/src/shared/ipc-channels'
import { markSaveStarted } from '../../apps/sheets-undo-keeps-formulas'
import { ipcRenderer } from '../electron-renderer'
import { holdSavedFiles } from '../saved-files'

export * from '../../../apps/sheets/src/renderer/save-actions'

type OpenWorkbook = original.SaveContext['openLazyWorkbook']

const POLL_MS = 50

/** Univer warns of a protected range when the next file is opened while it still loads the saved one. */
let loadingSavedWorkbook: Promise<void> = Promise.resolve()

/** GenOffice reports a save whose second step failed as a success, because nothing is left to write. */
let lastSaveFailed = false
const { desktopApi } = window
const { onCloseSaveRequest, reportCloseSaveResult } = desktopApi
Object.assign(desktopApi, {
  onCloseSaveRequest: (save) =>
    onCloseSaveRequest(() => {
      lastSaveFailed = false
      save()
    }),
  async reportCloseSaveResult(isSaved) {
    await loadingSavedWorkbook
    reportCloseSaveResult(isSaved && !lastSaveFailed)
  },
} satisfies Partial<typeof desktopApi>)

let saving: Promise<unknown> = Promise.resolve()
ipcRenderer.prepareBeforeSending(IPC_CHANNELS.selectWorkbook, async () => {
  await saving
  await loadingSavedWorkbook
})

async function untilFullyLoaded(
  workbook: original.SaveContext['lazyWorkbookRef'],
  firstRange: Promise<void>,
): Promise<void> {
  const opened = workbook.current
  await firstRange
  while (workbook.current === opened && opened?.flags.preloadRunning)
    await new Promise((resolve) => setTimeout(resolve, POLL_MS))
}

/**
 * GenOffice saves some workbooks in two steps, and both write the whole file under the same name. It opens the result
 * again after the last step that succeeded.
 */
const save: typeof original.handleSave = async (ctx, mode, ...rest) => {
  const workbook = ctx.lazyWorkbookRef.current
  if (workbook && mode !== 'recovery') markSaveStarted(workbook.editJournal)
  const handOverHeldFiles = holdSavedFiles()
  const openLazyWorkbook: OpenWorkbook = async (file, options) => {
    handOverHeldFiles()
    let firstRangeLoaded!: () => void
    const firstRange = new Promise<void>((resolve) => (firstRangeLoaded = resolve))
    const isOpen = await ctx.openLazyWorkbook(file, {
      ...options,
      onInitialRangeLoaded() {
        options?.onInitialRangeLoaded?.()
        firstRangeLoaded()
      },
    })
    if (isOpen) loadingSavedWorkbook = untilFullyLoaded(ctx.lazyWorkbookRef, firstRange)
    return isOpen ?? true
  }
  try {
    const outcome = await original.handleSave({ ...ctx, openLazyWorkbook }, mode, ...rest)
    lastSaveFailed = !outcome.ok
    return outcome
  } finally {
    handOverHeldFiles()
  }
}

export const handleSave: typeof original.handleSave = (...args) => {
  const outcome = save(...args)
  saving = outcome.catch(() => {})
  return outcome
}
