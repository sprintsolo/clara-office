/** The worker side of the page connection: what the desktop shell does around an editor tab. */
import { defaultAiSettings } from '@genoffice/ai-provider'
import { setUiLang, normalizeLang } from '@genoffice/i18n'
import {
  app,
  answered,
  eventFrom,
  handleWindowClosed,
  handleWindowOpenResult,
  handToPage,
  invoke,
  ipcMain,
  post,
  readScheme,
  wrapHandlers,
  type WebContents,
} from './electron-main'
import { makeDirs } from './fs-tree'
import { onBeforeLanding, placeFile, readFileSync } from './node/fs'
import { oneAtATime } from './one-at-a-time'
import type { SavedFile, ToPage, ToWorker } from './protocol'

/** Worker-only; TypeScript's DOM and worker libraries cannot be loaded together. */
declare class FileReaderSync {
  readAsArrayBuffer(blob: Blob): ArrayBuffer
}

/** The folder of the user's documents. A file written here is handed to the page. */
export const WORK = '/work'

let embedded = false
/** The application around the page decides which document the editor shows. Known once the page asks for one. */
export const isEmbedded = (): boolean => embedded

export interface Editor {
  /** Shows a document, or a new one, in an editor tab. */
  open(path: string | null, untitled: ArrayBuffer | null): Promise<WebContents>
  /** For a document that has its place outside `WORK`, as the first save of a new presentation gives it. */
  isOpenDocument?(webContentsId: number, path: string): boolean
  hasUnsavedEdits?(webContentsId: number): boolean
  runAgentCommand?(webContentsId: number, command: string, payload: unknown): Promise<unknown>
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

const SAVES = /:save(-as|-new|-to)?$/
/** A mail merge writes `.docx` files too, and an export `.csv` files. Only the command tells them from the document. */
const WRITES_FILES_LIKE_A_DOCUMENT = /:(merge-output|export-csv)$/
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
const kindOf = (path: string): SavedFile['kind'] =>
  writing !== null && SAVES.test(writing) && DOCUMENT.test(path) ? 'document' : 'export'

const writesNotHandedOver = new Set<string>()
export const doNotHandOverNextWrite = (path: string): void => void writesNotHandedOver.add(path)
export const handOverWritesTo = (path: string): void => void writesNotHandedOver.delete(path)

export const unreadFiles = new Map<string, File>()

export function serve({ open, isOpenDocument, hasUnsavedEdits, runAgentCommand }: Editor): void {
  let sender: WebContents | null = null
  let unsaved = false
  const reportUnsaved = (): void => {
    if (!sender || !hasUnsavedEdits || hasUnsavedEdits(sender.id) === unsaved) return
    unsaved = !unsaved
    post({ type: 'unsaved', unsaved })
  }
  onBeforeLanding(async (path, bytes) => {
    if (writesNotHandedOver.delete(path)) return
    if (!sender || !(isWork(path) || isOpenDocument?.(sender.id, path))) return
    await handToPage({
      kind: kindOf(path),
      name: path.slice(path.lastIndexOf('/') + 1),
      bytes: new Uint8Array(bytes()),
    })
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
        app.language = message.language
        app.systemLocale = message.systemLocale ?? message.language
        setUiLang(normalizeLang(message.language))
        const path = message.bytes && message.name ? `${WORK}/${message.name}` : null
        if (path) placeFile(path, message.bytes!)
        embedded = message.embedded ?? false
        sender = await open(path, path ? null : message.bytes)
        tellDocumentsFromExports()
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
          if (!runAgentCommand) throw new Error('this editor takes no commands from agents')
          if (!sender) throw new Error('the document is not open yet')
          const value = await runAgentCommand(sender.id, message.command, message.payload)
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
