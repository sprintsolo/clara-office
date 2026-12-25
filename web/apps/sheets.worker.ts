import '../runtime/globals'
import engineUrl from '../engine/dist/xlsx-engine.wasm?url'
import {
  configureSheetsRuntime,
  createSheetsView,
  queueWorkbookForView,
  requestSheetsClose,
  sheetsPendingEditCount,
} from '../../apps/sheets/src/main/sheets-main'
import { IPC_CHANNELS } from '../../apps/sheets/src/shared/ipc-channels'
import { loadEngine } from '../runtime/engine'
import { serve, WORK } from '../runtime/host'
import { askBeforeReplacing } from '../runtime/replace-document'
import { newWorkbook } from './new-workbook'
import { ENGINE_PATH } from '../runtime/node/child_process'
import type { WebContents } from '../runtime/electron-main'
import { showSheetsMenu } from './sheets-menu'

await loadEngine(engineUrl)
configureSheetsRuntime({ preloadPath: '', rendererFile: '', sidecarPath: ENGINE_PATH })
serve({
  async open(path) {
    const workbook = path ?? (await newWorkbook(WORK))
    const { webContents } = createSheetsView({ includeAiHandlers: false, openingWorkbook: true })
    askBeforeReplacing(IPC_CHANNELS.selectWorkbook, (view) =>
      requestSheetsClose(view as unknown as typeof webContents),
    )
    queueWorkbookForView(webContents, workbook)
    showSheetsMenu(webContents)
    return webContents as unknown as WebContents
  },
  hasUnsavedEdits: (id) => sheetsPendingEditCount(id) > 0,
})
