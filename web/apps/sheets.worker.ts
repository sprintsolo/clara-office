import '../runtime/globals'
import engineUrl from '../engine/dist/xlsx-engine.wasm?url'
import {
  configureSheetsRuntime,
  createSheetsView,
  requestSheetsClose,
  sheetsPendingEditCount,
} from '../../apps/sheets/src/main/sheets-main'
import { loadEngine } from '../runtime/engine'
import { serve, WORK } from '../runtime/host'
import { newWorkbook } from './new-workbook'
import { ENGINE_PATH } from '../runtime/node/child_process'
import type { WebContents } from '../runtime/electron-main'
import { showSheetsMenu } from './sheets-menu'
import { openWorkbooks } from './sheets-open'

await loadEngine(engineUrl)
configureSheetsRuntime({ preloadPath: '', rendererFile: '', sidecarPath: ENGINE_PATH })
serve({
  async open(path) {
    const workbook = path ?? (await newWorkbook(WORK))
    const { webContents } = createSheetsView({ includeAiHandlers: false, openingWorkbook: true })
    openWorkbooks(webContents as unknown as WebContents, workbook, () =>
      requestSheetsClose(webContents),
    )
    showSheetsMenu()
    return webContents as unknown as WebContents
  },
  hasUnsavedEdits: (id) => sheetsPendingEditCount(id) > 0,
})
