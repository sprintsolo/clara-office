import * as original from '../../../apps/sheets/src/renderer/save-actions'
import { IPC_CHANNELS } from '../../../apps/sheets/src/shared/ipc-channels'
import { ipcRenderer } from '../electron-renderer'
import { holdSavedFiles } from '../saved-files'

export * from '../../../apps/sheets/src/renderer/save-actions'

type OpenWorkbook = original.SaveContext['openLazyWorkbook']

const POLL_MS = 50

/** Univer warns of a protected range when the next file is opened while it still loads the saved one. */
let loadingSavedWorkbook: Promise<void> = Promise.resolve()
ipcRenderer.holdUntil(IPC_CHANNELS.closeSaveResult, () => loadingSavedWorkbook)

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
export const handleSave: typeof original.handleSave = async (ctx, ...rest) => {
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
    return await original.handleSave({ ...ctx, openLazyWorkbook }, ...rest)
  } finally {
    handOverHeldFiles()
  }
}
