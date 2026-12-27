import { authorizeMcpSheetWrite } from '../../apps/sheets/src/main/sheets-main'
import {
  createSheetsControl,
  installSheetsBridge,
} from '../../apps/shell/src/main/mcp/sheets-bridge'
import { askPageForAgent } from '../runtime/agent-in-page'
import { basename } from '../runtime/node/path'
import { unavailable } from '../runtime/unavailable'
import { excelTools } from './agent-tools/excel'
import { namesThatWorkWhileViewing, runTool } from './agent-tools/tool'

const bridge = createSheetsControl({
  openBlankTab: unavailable('openBlankTab'),
  authorizeSave: authorizeMcpSheetWrite,
})
export const takeAgentCommands = installSheetsBridge

async function save(webContentsId: number, path: string): Promise<unknown> {
  if (!/\.xlsx$/i.test(path))
    throw new Error(
      `only .xlsx workbooks can be saved by you: ask the user to save ${basename(path)}`,
    )
  await bridge.runCommand(webContentsId, 'save_sheet', { path, overwrite: true })
  return { ok: true, path: basename(path) }
}

const toolsFor = (webContentsId: number, path: string) =>
  excelTools({
    async runCommand(command, input) {
      await askPageForAgent('readFormulasInFile')
      return bridge.runCommand(webContentsId, command, input)
    },
    inPage: askPageForAgent,
    save: () => save(webContentsId, path),
  })
export const commandsThatRead = namesThatWorkWhileViewing(toolsFor(0, ''))
export const runAgentCommand = (
  webContentsId: number,
  command: string,
  input: unknown,
  path: string,
): Promise<unknown> => runTool(toolsFor(webContentsId, path), command, input)
