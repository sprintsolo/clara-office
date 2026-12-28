import '../runtime/globals'
import engineUrl from '../engine/dist/xlsx-engine.wasm?url'
import {
  configureSheetsRuntime,
  createSheetsView,
  installSheetsMenu,
  requestSheetsClose,
  sheetsFileRenamed,
  sheetsPendingEditCount,
} from '../../apps/sheets/src/main/sheets-main'
import { IPC_CHANNELS } from '../../apps/sheets/src/shared/ipc-channels'
import { loadEngine } from '../runtime/engine'
import { isEmbedded, moveFileIfThere, serve, WORK } from '../runtime/host'
import { newWorkbook, newWorkbookWithName } from './new-workbook'
import { ENGINE_PATH } from '../runtime/node/child_process'
import { WebContents } from '../runtime/electron-main'
import { commandsThatRead, runAgentCommand, takeAgentCommands } from './sheets-agent'
import { showSheetsMenu } from './sheets-menu'
import { openWorkbooks } from './sheets-open'

await loadEngine(engineUrl)
configureSheetsRuntime({ preloadPath: '', rendererFile: '', sidecarPath: ENGINE_PATH })
takeAgentCommands()
let workbook: string
serve({
  async open(path) {
    workbook = path ?? (await (isEmbedded() ? newWorkbookWithName : newWorkbook)(WORK))
    const { webContents } = createSheetsView({ includeAiHandlers: false, openingWorkbook: true })
    openWorkbooks(webContents as unknown as WebContents, workbook, () =>
      requestSheetsClose(webContents),
    )
    showSheetsMenu()
    return webContents as unknown as WebContents
  },
  hasUnsavedEdits: (id) => sheetsPendingEditCount(id) > 0,
  drawMenu: installSheetsMenu,
  rename(id, from, to) {
    const present = from ?? workbook
    const path = to(present)
    moveFileIfThere(present, path)
    const view = WebContents.fromId(id) as unknown as Parameters<typeof sheetsFileRenamed>[0]
    sheetsFileRenamed(view, present, path)
    return path
  },
  runAgentCommand: (id, command, input, path) =>
    runAgentCommand(id, command, input, path ?? workbook),
  commandsThatRead,
  saysThatItTakesCommandsOn: IPC_CHANNELS.mcpReady,
})
