import { authorizeMcpDocWrite } from '../../apps/docs/src/main/docs-main'
import { createDocsControl, installDocsBridge } from '../../apps/shell/src/main/mcp/docs-bridge'
import { askPageForAgent } from '../runtime/agent-in-page'
import { wrapHandler, type WebContents } from '../runtime/electron-main'
import { WORK } from '../runtime/host'
import { readdirSync, statSync } from '../runtime/node/fs'
import { basename } from '../runtime/node/path'
import { unavailable } from '../runtime/unavailable'
import { saveWithoutMovingThePictures } from './docs-lazy-pictures'
import type { wordTools as WordToolsFn } from './agent-tools/word'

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

async function save(
  webContentsId: number,
  documentPath: string | null,
  input: unknown,
): Promise<unknown> {
  const { path: given, overwrite = given === undefined } = input as {
    path?: string
    overwrite?: boolean
  }
  if (given === undefined && !documentPath)
    throw new Error('the document has no name yet: pass a file name that ends in .docx as "path"')
  const name = given ?? basename(documentPath!)
  if (!/^[^\\/.][^\\/]*\.docx$/i.test(name))
    throw new Error(
      'save_document takes a file name that ends in .docx as "path", without a folder',
    )
  const path = given === undefined ? documentPath! : pathOfFileNamed(name)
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

const loadAgentTools = () =>
  Promise.all([import('./agent-tools/tool'), import('./agent-tools/word')])

const toolsFor = (
  wordTools: typeof WordToolsFn,
  webContentsId: number,
  documentPath: string | null,
) =>
  wordTools({
    runCommand: (command, input) => bridge.runCommand(webContentsId, command, input),
    inPage: askPageForAgent,
    save: (input) => save(webContentsId, documentPath, input),
  })
let readCommands: Promise<readonly string[]> | null = null
export const commandsThatRead = (): Promise<readonly string[]> =>
  (readCommands ??= loadAgentTools()
    .then(([{ namesThatWorkWhileViewing }, { wordTools }]) =>
      namesThatWorkWhileViewing(toolsFor(wordTools, 0, null)),
    )
    .catch((error) => {
      readCommands = null
      throw error
    }))
export const runAgentCommand = async (
  webContentsId: number,
  command: string,
  input: unknown,
  documentPath: string | null,
): Promise<unknown> => {
  const [{ runTool }, { wordTools }] = await loadAgentTools()
  return runTool(
    toolsFor(wordTools, webContentsId, documentPath),
    command,
    withoutLoneSurrogates(input),
  )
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

export function takeAgentCommands(): void {
  installDocsBridge()
  keepDocumentAndUndoHistoryAfterSave()
}
