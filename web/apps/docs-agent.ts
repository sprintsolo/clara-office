import { authorizeMcpDocWrite } from '../../apps/docs/src/main/docs-main'
import { createDocsControl, installDocsBridge } from '../../apps/shell/src/main/mcp/docs-bridge'
import type { McpEditorCommandName } from '../../apps/shell/src/main/mcp/tools/document-tools'
import { wrapHandler } from '../runtime/electron-main'
import { WORK } from '../runtime/host'
import { existsSync, readdirSync } from '../runtime/node/fs'
import { unavailable } from '../runtime/unavailable'

const bridge = createDocsControl({
  openBlankTab: unavailable('openBlankTab'),
  authorizeSave: authorizeMcpDocWrite,
})

function pathOfFileNamed(name: string): string {
  const inFoldersOfPickedFiles = readdirSync(WORK).map((entry) => `${WORK}/${entry}/${name}`)
  return inFoldersOfPickedFiles.find(existsSync) ?? `${WORK}/${name}`
}

async function save(webContentsId: number, payload: unknown): Promise<unknown> {
  const { path: name, overwrite } = (payload ?? {}) as { path?: unknown; overwrite?: unknown }
  if (typeof name !== 'string' || !name || /[\\/]/.test(name))
    throw new Error(
      'save_document takes a file name without a folder as "path": the user receives the file as a download',
    )
  const path = pathOfFileNamed(name)
  try {
    const saved = await bridge.runCommand(webContentsId, 'save_document', { path, overwrite })
    return { ...(saved as object), path: name }
  } catch (error) {
    throw new Error((error as Error).message.replaceAll(path, name), { cause: error })
  }
}

export const runAgentCommand = (
  webContentsId: number,
  command: string,
  payload: unknown,
): Promise<unknown> =>
  command === 'save_document'
    ? save(webContentsId, payload)
    : bridge.runCommand(webContentsId, command as McpEditorCommandName, payload)

export function takeAgentCommands(): void {
  installDocsBridge()
  /** With this answer GenOffice does not read the saved file back, which could empty the undo history. */
  wrapHandler('docs:save-to', (saveTo) => async (...args) => ({
    ...((await saveTo(...args)) as object),
    passwordIntentPending: true,
  }))
}
