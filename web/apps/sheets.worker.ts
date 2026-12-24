import '../runtime/globals'
import engineUrl from '../engine/dist/xlsx-engine.wasm?url'
import {
  configureSheetsRuntime,
  createSheetsView,
  queueWorkbookForView,
  setSheetsNewBlank,
} from '../../apps/sheets/src/main/sheets-main'
import { loadEngine } from '../runtime/engine'
import { serve } from '../runtime/host'
import { ENGINE_PATH } from '../runtime/node/child_process'
import type { WebContents } from '../runtime/electron-main'

await loadEngine(engineUrl)
configureSheetsRuntime({ preloadPath: '', rendererFile: '', sidecarPath: ENGINE_PATH })
serve((path) => {
  if (!path) setSheetsNewBlank()
  const view = createSheetsView({ includeAiHandlers: false, openingWorkbook: path !== null })
  if (path) queueWorkbookForView(view.webContents, path)
  return view.webContents as unknown as WebContents
})
