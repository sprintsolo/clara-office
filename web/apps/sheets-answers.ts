import type { WorkbookSaveResult } from '../../apps/sheets/src/shared/desktop-api'
import { IPC_CHANNELS } from '../../apps/sheets/src/shared/ipc-channels'
import { ipcRenderer } from '../runtime/electron-renderer'

type Kept = Extract<WorkbookSaveResult, { sessionKept: true }>
let kept: Kept | undefined
const invoke = ipcRenderer.invoke.bind(ipcRenderer)
async function save(args: unknown[]): Promise<unknown> {
  const answer = (await invoke(IPC_CHANNELS.saveWorkbook, ...args)) as WorkbookSaveResult
  if ('sessionKept' in answer) kept = answer
  return answer
}
ipcRenderer.invoke = (channel, ...args) =>
  channel === IPC_CHANNELS.saveWorkbook ? save(args) : invoke(channel, ...args)

/**
 * GenOffice's preload refuses the answer to an AutoSave that left the workbook open, although the file is written. The
 * workbook would count as edited, and be saved again every time.
 */
const { desktopApi } = window
const { saveWorkbookEdits } = desktopApi
Object.assign(desktopApi, {
  async saveWorkbookEdits(request) {
    kept = undefined
    try {
      return await saveWorkbookEdits(request)
    } catch (error) {
      if (kept) return kept
      throw error
    }
  },
} satisfies Partial<typeof desktopApi>)
