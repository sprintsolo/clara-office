/** The worker side of the page connection: what the desktop shell does around an editor tab. */
import { zipSync } from 'fflate'
import { defaultAiSettings } from '@genoffice/ai-provider'
import type { EditorSettings } from '../embed/embed'
import {
  app,
  answered,
  eventFrom,
  handleWindowClosed,
  handleWindowOpenResult,
  moveToPageAndStore,
  invoke,
  ipcMain,
  post,
  readScheme,
  untilCallsInProgressEnd,
  wrapHandlers,
  type WebContents,
} from './electron-main'
import { makeDirs } from './fs-tree'
import { keepFile, keepWhatThePersonSetsUp, takeWhatIsKept } from './kept-files'
import { nameOfKeptFile } from './kept-names'
import { existsSync, onBeforeLanding, placeFile, readFileSync, renameSync, rmSync } from './node/fs'
import { basename, dirname, extname } from './node/path'
import { oneAtATime } from './one-at-a-time'
import {
  DOCUMENT_NAME,
  DOCUMENT_REPLACED,
  RENAME,
  SET,
  type SavedFile,
  type ToPage,
  type ToWorker,
} from './protocol'
import { refuseRecentFiles, supplyRecentFiles } from './recent-files'
import { applySettings, speak } from './settings'

/** Worker-only; TypeScript's DOM and worker libraries cannot be loaded together. */
declare class FileReaderSync {
  readAsArrayBuffer(blob: Blob): ArrayBuffer
}

/** The folder of the user's documents. A file written here is handed to the page. */
export const WORK = '/work'

let embedded = false
export const isEmbedded = (): boolean => embedded
let connectsAgents = false
export const mayConnectAgents = (): boolean => connectsAgents

export interface Editor {
  /** Shows a document, or a new one, in an editor tab. */
  open(path: string | null, untitled: ArrayBuffer | null): Promise<WebContents>
  isOpenDocumentOutsideWork?(webContentsId: number, path: string): boolean
  hasUnsavedEdits?(webContentsId: number): boolean
  /** Whether this file is the document. Without it, that is what a save writes. The others are exports. */
  isDocument?(path: string): boolean
  /** Whether the editor keeps what it writes here, and hands the file over when somebody saves. */
  keepsUntilSaved?(path: string, copyBytes: () => Uint8Array<ArrayBuffer>): boolean
  drawMenu(webContentsId: number): void
  rename(webContentsId: number, path: string | null, to: (path: string) => string): string
  setViewing?(webContentsId: number, viewing: boolean): Promise<void>
  commandsThatRead?: readonly string[] | (() => Promise<readonly string[]>)
  saysThatItTakesCommandsOn?: string
  runAgentCommand?(
    webContentsId: number,
    command: string,
    input: unknown,
    documentPath: string | null,
  ): Promise<unknown>
}

// The editors ask for these even with the AI off; the desktop shell answers them.
ipcMain.handle('ai:get-settings', () => defaultAiSettings())
ipcMain.handle('app:get-auto-save-default', () => {
  try {
    const saved = JSON.parse(
      readFileSync(`${app.getPath('userData')}/app-settings.json`, 'utf8') as string,
    ) as { autoSaveDefault?: unknown; autoSaveDefaultUpdatedAt?: unknown }
    return {
      on: saved.autoSaveDefault === true,
      updatedAt:
        typeof saved.autoSaveDefaultUpdatedAt === 'number' && saved.autoSaveDefaultUpdatedAt > 0
          ? saved.autoSaveDefaultUpdatedAt
          : 0,
    }
  } catch {
    return { on: false, updatedAt: 0 }
  }
})

const isWork = (path: string): boolean => path.startsWith(`${WORK}/`) && !path.endsWith('.tmp')

const SAVES = /:(save(-as|-new|-to)?|update-password)$/
const WRITES_FILES_LIKE_A_DOCUMENT = /:(merge-output|organizer-save|export-csv)$/
const EXTENSION = /\.(docx|xls[xm]?|csv|tsv|ots|ods|pptx?|odp|otp)$/i
const DOCUMENT = /\.(docx|xlsx|xlsm|csv|pptx)$/i
let writing: string | null = null

function tellDocumentsFromExports(): void {
  const inTurn = oneAtATime(async (channel: string, write: () => unknown) => {
    writing = channel
    try {
      return await write()
    } finally {
      writing = null
    }
  })
  wrapHandlers(
    (channel) => SAVES.test(channel) || WRITES_FILES_LIKE_A_DOCUMENT.test(channel),
    (channel, handler) =>
      (...args) =>
        inTurn(channel, () => handler(...args)),
  )
}
export const isSaving = (): boolean => writing !== null && SAVES.test(writing)
const isSavedDocument = (path: string): boolean => isSaving() && DOCUMENT.test(path)

const writesNotHandedOver = new Set<string>()
export const doNotHandOverNextWrite = (path: string): void => void writesNotHandedOver.add(path)
export const handOverWritesTo = (path: string): void => void writesNotHandedOver.delete(path)

interface Written {
  path: string
  replaced: Uint8Array | null
  bytes: Uint8Array<ArrayBuffer>
}
let together: Written[] | null = null

export interface Outcome {
  ok: boolean
  error?: string
  path?: string
}
/** Of several downloads in a row a browser lets the first through and holds the others back until the user agrees. */
async function storeTogether(name: string, written: Written[]): Promise<string | undefined> {
  const files = written.map(({ path, bytes }) => ({ name: path.slice(WORK.length + 1), bytes }))
  if (files.length === 1) await moveToPageAndStore({ kind: 'export', ...files[0]! })
  else if (embedded) await moveToPageAndStore({ kind: 'export', name, files })
  else {
    const bytes = zipSync(Object.fromEntries(files.map((each) => [each.name, each.bytes])), {
      level: 0,
    })
    await moveToPageAndStore({ kind: 'export', name: `${name}.zip`, bytes })
    return `${WORK}/${name}.zip`
  }
  return undefined
}
const collectWrites = oneAtATime(async (write: () => Promise<Outcome>) => {
  const written: Written[] = (together = [])
  try {
    return { outcome: await write(), written }
  } finally {
    together = null
    for (const { path, replaced } of written)
      if (replaced) placeFile(path, replaced)
      else rmSync(path, { force: true })
  }
})
export async function handOverTogether(
  write: () => Promise<Outcome>,
  name: (outcome: Outcome) => string,
): Promise<Outcome> {
  try {
    const { outcome, written } = await collectWrites(write)
    if (!outcome.ok || written.length === 0) return outcome
    const path = await storeTogether(name(outcome), written)
    return path ? { ...outcome, path } : outcome
  } catch (error) {
    return { ok: false, error: String(error) }
  }
}

export const unreadFiles = new Map<string, File>()

export function moveFileIfThere(from: string, to: string): void {
  if (existsSync(from)) renameSync(from, to)
}

export const untilSavesEnd = () =>
  untilCallsInProgressEnd((channel) => /:save(-as|-new|-to)?$/.test(channel))

type Permission = symbol
let permission: Permission | null = null
let documentPath: string | null = null
let handedOver = false
export const wasDocumentHandedOver = (): boolean => handedOver
export const isDocumentAt = (path: string | null): boolean => documentPath === path

export function replaceDocument(path: string | null): void {
  documentPath = path
  if (embedded) return
  permission = null
  post({ type: 'event', channel: DOCUMENT_REPLACED, args: [] })
}

const inTurn = oneAtATime((run: () => Promise<unknown>) => run())
export const betweenCommandsOfAgents = <T>(replace: () => Promise<T>): Promise<T> =>
  inTurn(async () => {
    await untilSavesEnd()
    return replace()
  }) as Promise<T>

const LONGEST_READING_MS = 24_000
function untilEditorTakesCommands(channel: string | undefined): () => Promise<void> {
  if (channel === undefined) return async () => {}
  const isReady = new Promise<void>((resolve) => ipcMain.once(channel, () => resolve()))
  return () =>
    new Promise((resolve, reject) => {
      const tooLate = setTimeout(
        () => reject(new Error('the document is still being read: retry in a moment')),
        LONGEST_READING_MS,
      )
      void isReady.then(() => {
        clearTimeout(tooLate)
        resolve()
      })
    })
}

let sender: WebContents | null = null
export const replaceView = (view: WebContents): void => void (sender = view)

let viewing = false
export const isViewing = (): boolean => viewing

export function serve({
  open,
  isOpenDocumentOutsideWork,
  hasUnsavedEdits,
  isDocument = isSavedDocument,
  keepsUntilSaved,
  runAgentCommand,
  commandsThatRead,
  saysThatItTakesCommandsOn,
  drawMenu,
  rename,
  setViewing,
}: Editor): void {
  const untilReady = untilEditorTakesCommands(saysThatItTakesCommandsOn)
  ipcMain.handle(SET, async (_event, settings) => {
    const { mode, agents, ...rest } = settings as Partial<EditorSettings>
    if (agents !== undefined) permission = agents ? (permission ?? Symbol()) : null
    const { id } = sender!
    await applySettings(rest, () => drawMenu(id))
    if (mode === undefined || (mode === 'viewing') === viewing) return
    viewing = mode === 'viewing'
    await setViewing?.(id, viewing)
    drawMenu(id)
  })
  ipcMain.handle(RENAME, async (_event, name) => {
    const stem = String(name).trim().replace(/[/\\]/g, '-').replace(EXTENSION, '')
    if (!stem || stem.startsWith('.')) throw new Error('a document needs a name')
    await untilSavesEnd()
    const renamed = (path: string) => `${dirname(path)}/${stem}${extname(path)}`
    documentPath = rename(sender!.id, documentPath, renamed)
    return basename(documentPath)
  })
  ipcMain.handle(DOCUMENT_NAME, () => (documentPath === null ? null : basename(documentPath)))
  function expectInForce(given: Permission | null): void {
    if (given === null || given !== permission)
      throw new Error(
        embedded
          ? 'the application does not allow agents to use this document'
          : 'the user has not connected an agent to this document',
      )
  }
  async function runForAgent(command: string, input: unknown): Promise<unknown> {
    const given = permission
    expectInForce(given)
    await untilReady()
    return inTurn(() => {
      expectInForce(given)
      return runOnDocument(command, input)
    })
  }
  async function runOnDocument(command: string, input: unknown): Promise<unknown> {
    if (!runAgentCommand) throw new Error('this editor takes no commands from agents')
    if (!sender) throw new Error('the document is not open yet')
    if (viewing) {
      const readable =
        typeof commandsThatRead === 'function' ? await commandsThatRead() : commandsThatRead
      if (!readable?.includes(command))
        throw new Error('the document is open for viewing only, so it cannot be changed or saved')
    }
    return runAgentCommand(sender.id, command, input, documentPath)
  }
  let unsaved = false
  const reportUnsaved = (): void => {
    if (!sender || !hasUnsavedEdits || hasUnsavedEdits(sender.id) === unsaved) return
    unsaved = !unsaved
    post({ type: 'unsaved', unsaved })
  }
  onBeforeLanding(async (path, copyBytes) => {
    refuseRecentFiles(path)
    const kept = nameOfKeptFile(path)
    if (kept) return keepFile(kept, copyBytes())
    if (writesNotHandedOver.delete(path)) return
    if (!sender || !(isWork(path) || isOpenDocumentOutsideWork?.(sender.id, path))) return
    if (keepsUntilSaved?.(path, copyBytes)) return
    const kind: SavedFile['kind'] = isDocument(path) ? 'document' : 'export'
    if (together && kind === 'export') {
      const replaced = existsSync(path) ? (readFileSync(path) as Uint8Array) : null
      return void together.push({ path, replaced, bytes: copyBytes() })
    }
    await moveToPageAndStore({ kind, name: basename(path), bytes: copyBytes() })
    if (kind !== 'document') return
    documentPath = path
    handedOver = true
  })
  const handleWindowMessage = async (
    wc: WebContents,
    reply: (message: ToPage, transfer?: Transferable[]) => void,
    message: ToWorker,
  ): Promise<void> => {
    switch (message.type) {
      case 'invoke':
        try {
          const value = await invoke(wc, message.channel, message.args)
          return reply({ type: 'result', id: message.id, value })
        } catch (error) {
          return reply({ type: 'result', id: message.id, error: String(error) })
        }
      case 'send':
        return void ipcMain.emit(message.channel, eventFrom(wc), ...message.args)
      case 'media': {
        const media = await readScheme(message.url)
        return reply({
          type: 'media',
          id: message.id,
          body: media?.body ?? null,
          mime: media?.mime ?? '',
        })
      }
      default:
        return
    }
  }
  const onMessage = async (message: ToWorker): Promise<void> => {
    switch (message.type) {
      case 'open': {
        await speak(message.language)
        app.systemLocale = message.systemLocale ?? message.language
        const path = message.bytes && message.name ? `${WORK}/${message.name}` : null
        if (path) placeFile(path, message.bytes!)
        documentPath = path
        embedded = message.embedded ?? false
        connectsAgents = message.connectsAgents ?? false
        takeWhatIsKept(message.kept ?? {})
        supplyRecentFiles(message.recentFiles ?? [])
        sender = await open(path, path ? null : message.bytes)
        tellDocumentsFromExports()
        keepWhatThePersonSetsUp()
        return post({ type: 'opened' })
      }
      case 'invoke':
      case 'send':
      case 'media':
        return handleWindowMessage(sender!, post, message)
      case 'file':
        makeDirs(message.path.slice(0, message.path.lastIndexOf('/')))
        unreadFiles.set(message.path, message.file)
        placeFile(message.path, new FileReaderSync().readAsArrayBuffer(message.file))
        return void unreadFiles.delete(message.path)
      case 'answer':
        return answered(message.id, message.value)
      case 'window-open-result': {
        const wc = handleWindowOpenResult(message.id, message.ok, message.port)
        const port = message.port
        if (wc && port) {
          const reply = (replyMessage: ToPage, transfer: Transferable[] = []): void => {
            if (!wc.isDestroyed()) port.postMessage(replyMessage, transfer)
          }
          port.addEventListener('message', (event: MessageEvent<ToWorker>) => {
            handleWindowMessage(wc, reply, event.data)
              .catch((error: unknown) => console.error(error))
              .finally(reportUnsaved)
          })
          port.start()
        }
        return
      }
      case 'window-closed':
        return handleWindowClosed(message.id)
      case 'agent':
        try {
          const value = await runForAgent(message.command, message.input)
          return post({ type: 'agent-result', id: message.id, value })
        } catch (error) {
          return post({ type: 'agent-result', id: message.id, error: (error as Error).message })
        }
    }
  }
  self.addEventListener('message', (event: MessageEvent<ToWorker>) => {
    onMessage(event.data)
      .catch((error: unknown) => {
        console.error(error)
        post({ type: 'failed', message: String(error) })
      })
      .finally(reportUnsaved)
  })
  post({ type: 'ready' })
}
