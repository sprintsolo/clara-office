import { authorizeMcpDocWrite } from '../../apps/docs/src/main/docs-main'
import { setDocPassword, snapshotDocPassword } from '../../apps/docs/src/main/docx-encryption'
import { createDocsControl, installDocsBridge } from '../../apps/shell/src/main/mcp/docs-bridge'
import type { McpEditorCommandName } from '../../apps/shell/src/main/mcp/tools/document-tools'
import { ipcMain, wrapHandler, type WebContents } from '../runtime/electron-main'
import { WORK } from '../runtime/host'
import { readdirSync, statSync } from '../runtime/node/fs'
import { basename } from '../runtime/node/path'
import { unavailable } from '../runtime/unavailable'
import { saveWithoutMovingThePictures } from './docs-lazy-pictures'

const bridge = createDocsControl({
  openBlankTab: unavailable('openBlankTab'),
  authorizeSave: authorizeMcpDocWrite,
})

/** File systems of the user take names for the same that differ in these. */
const comparable = (name: string) => name.normalize('NFC').toLowerCase()

function pathOfFileNamed(name: string): string {
  const files = readdirSync(WORK).flatMap((entry) => {
    const path = `${WORK}/${entry}`
    const isFolderOfPickedFile = statSync(path)!.isDirectory()
    return isFolderOfPickedFile ? readdirSync(path).map((file) => `${path}/${file}`) : [path]
  })
  return files.find((path) => comparable(basename(path)) === comparable(name)) ?? `${WORK}/${name}`
}

async function save(webContentsId: number, payload: unknown): Promise<unknown> {
  const { path: name, overwrite } = (payload ?? {}) as { path?: unknown; overwrite?: unknown }
  if (typeof name !== 'string' || !/^[^\\/.][^\\/]*\.docx$/i.test(name))
    throw new Error(
      'save_document takes a file name that ends in .docx as "path", without a folder: the user receives the file as a download',
    )
  const path = pathOfFileNamed(name)
  try {
    const saved = await bridge.runCommand(webContentsId, 'save_document', { path, overwrite })
    return { ...(saved as object), path: basename(path) }
  } catch (error) {
    throw new Error((error as Error).message.replaceAll(path, basename(path)), { cause: error })
  }
}

const withoutLoneSurrogates = (payload: unknown): unknown =>
  payload === undefined
    ? undefined
    : JSON.parse(
        JSON.stringify(payload, (_key, value) =>
          typeof value === 'string' ? value.toWellFormed() : value,
        ),
      )

export async function runAgentCommand(
  webContentsId: number,
  command: string,
  payload: unknown,
): Promise<unknown> {
  const safe = withoutLoneSurrogates(payload)
  return command === 'save_document'
    ? save(webContentsId, safe)
    : bridge.runCommand(webContentsId, command as McpEditorCommandName, safe)
}

function keepDocumentAndUndoHistoryAfterSave(): void {
  const leavesTheDocumentAsItIs = { passwordIntentPending: true }
  wrapHandler('docs:save-to', (saveTo) => (event, path, ...rest) => {
    const { sender } = event as { sender: WebContents }
    return saveWithoutMovingThePictures(path as string, sender.id, async () => ({
      ...((await saveTo(event, path, ...rest)) as object),
      ...leavesTheDocumentAsItIs,
    }))
  })
}

/** GenOffice saves for an agent with the password of a document that has no file yet, and so drops that of an open file. */
function keepPasswordInAgentSaves(): void {
  let openPath: string | null = null
  ipcMain.handle('docs:agent-saves', (_event: unknown, path: string | null) => {
    openPath = path
  })
  for (const channel of ['docs:save-as', 'docs:save-new', 'docs:save-to'])
    wrapHandler(channel, (save) => async (event, ...args) => {
      const { sender } = event as { sender: WebContents }
      if (channel === 'docs:save-to' && openPath)
        setDocPassword(sender.id, null, snapshotDocPassword(sender.id, openPath).password)
      const saved = (await save(event, ...args)) as { ok: boolean; path?: string }
      if (saved.ok) openPath = saved.path ?? openPath
      return saved
    })
}

export function takeAgentCommands(): void {
  installDocsBridge()
  keepDocumentAndUndoHistoryAfterSave()
  keepPasswordInAgentSaves()
}
