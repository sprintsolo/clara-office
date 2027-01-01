import { LARGEST_FILE, REASONS, type refusalsIn } from '../apps/refusals'
import type { EditorName, EditorSettings, EmbedErrorCode } from '../embed/embed'
import { endConnection, offerDocument } from './agent-connection'
import { keepKeysOfDialogFromEditorLoadedLater, showAgentDialog } from './agent-dialog'
import { showSignWhileRibbonButtonIsHidden } from './agent-sign'
import {
  createChildWindowHost,
  isChildWindow,
  takeChildWindowPort,
  type ChildWindowCallbacks,
} from './child-windows'
import {
  pickFiles,
  showMessage,
  coverPageForGood,
  leaveEscapeToMessages,
  type Filter,
  type MessageOptions,
} from './dialog'
import {
  connect,
  connectPort,
  ipcRenderer,
  runAgentCommand,
  sendFile,
  untilReady,
} from './electron-renderer'
import { isEmbedded, untilApplicationConnects, type Application } from './embedded'
import {
  didApplicationTakeFailure,
  documentIsNew,
  documentWasRead,
  onDocumentFailure,
  wasDocumentRead,
} from './given-document'
import { guardImeEnter } from './ime-enter'
import {
  keepInApplication,
  readKeptFiles,
  readKeptText,
  writeKeptFile,
  writeKeptText,
} from './kept'
import { askToForgetEverything, askWhereToSave } from './kept-dialogs'
import { APP_SETTINGS, KEYBOARDS } from './kept-names'
import { changeLanguage, inChosenLanguage, language, onMac } from './language'
import { takeHandover, type HandedDocument } from './new-tab'
import {
  CONNECT_AGENT,
  DOCUMENT_NAME,
  DOCUMENT_REPLACED,
  FORGET,
  KEPT_ELSEWHERE,
  OPEN_RECENT,
  RENAME,
  SET,
  type AnswersToAgent,
  type CommandInPage,
} from './protocol'
import {
  deliverInsteadOfDownloading,
  handOver,
  hasUndeliveredFile,
  renameUndeliveredFile,
} from './saved-files'
import { untilSavesEndInPage } from './saves-in-page'
import { hideWhatIsTakenAway, showWhatIsGivenBack } from './shown'
import type { VideoPosterRequest } from './video-poster'
import { lockDocument, unlockDocument } from './viewing'

const LABELS = {
  en: {
    lostWindow: 'This window is no longer connected',
    lostWindowDetail: 'Open it again from the editor window.',
  },
  ko: {
    lostWindow: '이 창의 연결이 끊어졌습니다',
    lostWindowDetail: '편집기 창에서 다시 열어 주세요.',
  },
}

export interface EditorPage {
  editor: EditorName
  worker: Worker | (() => Worker)
  preload(): Promise<unknown>
  renderer(): Promise<unknown>
  mediaScheme?: `${string}:`
  editsUnknownToWorker?(): boolean
  isEdited(): boolean
  finishTyping?(): Promise<void>
  showViewing?(viewing: boolean): Promise<void>
  answersToAgent?(): AnswersToAgent
  childWindows?: ChildWindowCallbacks
  openableExtensions: readonly string[]
  refusals: ReturnType<typeof refusalsIn>
  showsGivenOrEmptyDocument(): boolean
}

interface MainProcess {
  worker: Worker
  ready: Promise<void>
}

interface Start {
  name: string
  bytes: ArrayBuffer | null
  settings?: Partial<EditorSettings>
  recentFiles?: string[]
}

let unsaved = false
const hasUnsavedEdits = (page: EditorPage) => unsaved || hasUndeliveredFile() || page.isEdited()

export async function startPage(page: EditorPage): Promise<void> {
  if (!('process' in globalThis))
    Object.assign(globalThis, { process: { platform: onMac ? 'darwin' : 'linux', env: {} } })
  leaveEscapeToMessages()
  const query = new URLSearchParams(location.search)
  if (isChildWindow(query)) {
    const labels = inChosenLanguage(LABELS)
    const port = await takeChildWindowPort(query)
    if (!port) {
      await showMessage({ message: labels.lostWindow, detail: labels.lostWindowDetail })
      return
    }
    connectPort(port, page.mediaScheme)
    await page.preload()
    await page.renderer()
    return
  }
  const worker = typeof page.worker === 'function' ? page.worker() : page.worker
  const main = { worker, ready: untilReady(worker) }
  if (isEmbedded) return openForApplication(page, main, query, await untilApplicationConnects())
  const handover = takeHandover(query)
  try {
    const start = await startOf(query.get('file'), handover?.document)
    await openPage(page, main, query, start)
    handover?.finish(true)
  } catch (error) {
    handover?.finish(false)
    throw error
  }
}

async function startOf(
  source: string | null,
  handed: HandedDocument = { kind: 'blank' },
): Promise<Start> {
  if (source) {
    const response = await fetch(source)
    if (!response.ok) throw new Error(`cannot open ${source}: HTTP ${response.status}`)
    const name = decodeURIComponent(new URL(source, location.href).pathname.split('/').pop()!)
    return { name, bytes: await response.arrayBuffer() }
  }
  if (handed.kind === 'blank') return { name: '', bytes: null }
  return {
    name: handed.kind === 'file' ? handed.name : '',
    bytes: handed.bytes.slice().buffer as ArrayBuffer,
  }
}

const connectsAgents = (page: EditorPage) =>
  !!page.answersToAgent && !isEmbedded && window.parent === window

function letPersonConnectAgent({ editor }: EditorPage): void {
  offerDocument({
    allow: async (agents) => ipcRenderer.invoke(SET, { agents }),
    run: runAgentCommand,
    describe: async () => ({
      editor,
      name: (await ipcRenderer.invoke(DOCUMENT_NAME)) as string | null,
      visible: document.visibilityState === 'visible',
    }),
  })
  ipcRenderer.on(CONNECT_AGENT, showAgentDialog)
  ipcRenderer.on(DOCUMENT_REPLACED, () => endConnection('document-replaced'))
  window.addEventListener('pagehide', () => endConnection())
  keepKeysOfDialogFromEditorLoadedLater()
  showSignWhileRibbonButtonIsHidden()
}

const HELD_BY_WORKER: string[] = [onMac ? KEYBOARDS.mac : KEYBOARDS.other, APP_SETTINGS]
const POLL_MS = 50
const UNSAVED_POLL_MS = 200

async function applySettings(
  settings: Partial<EditorSettings>,
  isViewing: (viewing: boolean) => Promise<void>,
): Promise<void> {
  const { language, mode } = settings
  if (language) await changeLanguage(language)
  if (mode === 'viewing') await isViewing(true)
  hideWhatIsTakenAway(settings)
  await ipcRenderer.invoke(SET, settings)
  showWhatIsGivenBack(settings)
  if (mode === 'editing') await isViewing(false)
}

function reportUnsavedEdits(page: EditorPage, report: Application['unsaved']): void {
  let reported = false
  setInterval(() => {
    if (hasUnsavedEdits(page) === reported) return
    reported = !reported
    report(reported)
  }, UNSAVED_POLL_MS)
}

async function openForApplication(
  page: EditorPage,
  main: MainProcess,
  query: URLSearchParams,
  application: Application,
): Promise<void> {
  const { document: given, opened, openFailed, store, unsaved } = application
  const { refusals } = page
  let isSettled = false
  /** An empty document in the place of the given one could be saved over it, so the editor ends. */
  function fail(code: EmbedErrorCode, title: string, message: string): boolean {
    if (isSettled) return false
    isSettled = true
    main.worker.terminate()
    openFailed(code, message)
    coverPageForGood(title, message)
    return true
  }
  const refuse = (why: 'otherKind' | 'tooLarge' | 'canceled') =>
    void fail(REASONS[why], refusals.title, refusals[why])

  const name = given === 'new' ? '' : given.name.replace(/[/\\]/g, '-')
  const bytes = given === 'new' ? null : given.bytes
  if (bytes) {
    const extension = /.\.([^.]+)$/.exec(name)?.[1]?.toLowerCase() ?? ''
    if (!page.openableExtensions.includes(extension)) return refuse('otherKind')
    if (bytes.byteLength > LARGEST_FILE) return refuse('tooLarge')
  }
  deliverInsteadOfDownloading(store)
  main.worker.addEventListener('error', ({ message }) =>
    fail('failed', refusals.title, message || 'worker failed'),
  )
  if (given === 'new') documentIsNew()
  else onDocumentFailure(({ reason = 'damaged', title, detail }) => fail(reason, title, detail))
  let settings: Partial<EditorSettings>
  try {
    settings = application.settings()
    const personal = application.personal()
    if (personal) application.onKeptElsewhere(keepInApplication(personal, application.keep))
    ipcRenderer.on(OPEN_RECENT, (_event: unknown, index: number) => application.openRecent(index))
    if (settings.language) await changeLanguage(settings.language)
    const recentFiles = application.recent()
    await openPage(page, main, query, { name, bytes, settings, recentFiles })
  } catch (error) {
    fail('failed', refusals.title, String(error))
    throw error
  }
  while (!isSettled && !page.showsGivenOrEmptyDocument())
    await new Promise((done) => setTimeout(done, POLL_MS))
  if (isSettled) return
  if (given !== 'new' && !wasDocumentRead()) return refuse('canceled')
  if (settings.mode === 'viewing') await page.showViewing?.(true)
  isSettled = true
  opened({
    set: (changes) =>
      applySettings(changes, async (viewing) => {
        if (viewing) await page.finishTyping?.()
        if (viewing) lockDocument()
        else unlockDocument()
        await page.showViewing?.(viewing)
      }),
    rename: async (name) => {
      await untilSavesEndInPage()
      const given = (await ipcRenderer.invoke(RENAME, name)) as string
      renameUndeliveredFile(given)
      document.title = given
      return given
    },
    runAgentCommand,
  })
  reportUnsavedEdits(page, unsaved)
}

async function openPage(
  page: EditorPage,
  { worker, ready }: MainProcess,
  query: URLSearchParams,
  { name, bytes, settings, recentFiles = [] }: Start,
): Promise<void> {
  // The renderer reads these the way it does inside a tab of GenOffice's shell.
  query.set('mode', 'tab')
  query.set('openingWorkbook', '1')
  history.replaceState(null, '', `?${query}`)

  guardImeEnter()

  window.addEventListener('beforeunload', (event) => {
    if (hasUnsavedEdits(page) || page.editsUnknownToWorker?.()) event.preventDefault()
  })

  const childWindows = createChildWindowHost(
    (message, transfer = []) => worker.postMessage(message, transfer),
    page.childWindows,
  )
  const readTextsOfWorker = () =>
    Object.fromEntries(HELD_BY_WORKER.map((each) => [each, readKeptText(each)]))
  const kept = readTextsOfWorker()
  await connect(
    worker,
    ready,
    {
      store: handOver,
      unsaved(value) {
        unsaved = value
      },
      documentRead: documentWasRead,
      openFailed(failure) {
        const { file, title, detail } = failure
        if (!failure.reason || !didApplicationTakeFailure(failure))
          void showMessage({ message: title, detail: `${file}: ${detail}` })
      },
      openWindow({ id, url, width, height }) {
        childWindows.open(id, url, width, height)
      },
      closeWindow(id) {
        childWindows.close(id)
      },
      focusWindow() {
        window.focus()
      },
      message: (options) => showMessage(options as MessageOptions),
      async open(options) {
        const { filters = [], properties = [] } = options as {
          filters?: Filter[]
          properties?: string[]
        }
        // What the editors write to a folder reaches the user as downloads.
        if (properties.includes('openDirectory')) return { canceled: false, filePaths: ['/work'] }
        const files = await pickFiles(filters, properties.includes('multiSelections'))
        return {
          canceled: files.length === 0,
          filePaths: files.map((file) => sendFile(file, '/work')),
        }
      },
      async save(options) {
        const { defaultPath = '', filters = [] } = options as {
          defaultPath?: string
          filters?: Filter[]
        }
        const path = await askWhereToSave(defaultPath, filters)
        return { canceled: path === null, filePath: path ?? '' }
      },
      async external(options) {
        window.open((options as { url: string }).url, '_blank', 'noopener,noreferrer')
      },
      async 'video-poster'(options) {
        try {
          const { extractVideoPoster } = await import('./video-poster')
          return await extractVideoPoster(options as VideoPosterRequest)
        } catch (error) {
          console.error(error)
          return null
        }
      },
      async keep(options) {
        const { name, value } = options as { name: string; value: string | Uint8Array | null }
        try {
          if (HELD_BY_WORKER.includes(name)) writeKeptText(name, value as string | null)
          else await writeKeptFile(name, value as Uint8Array | null)
          return {}
        } catch (error) {
          console.error(error)
          return { error: error instanceof Error ? error.message : String(error) }
        }
      },
      async 'kept-files'(prefix) {
        try {
          return { files: await readKeptFiles(prefix as string) }
        } catch (error) {
          console.error(error)
          return { error: error instanceof Error ? error.message : String(error) }
        }
      },
      async agent(options) {
        const { command, input } = options as { command: CommandInPage; input: unknown }
        try {
          return { value: await page.answersToAgent!()[command]!(input) }
        } catch (error) {
          return { error: error instanceof Error ? error.message : String(error) }
        }
      },
    },
    {
      name,
      bytes,
      language,
      systemLocale: navigator.language,
      embedded: isEmbedded,
      connectsAgents: connectsAgents(page),
      kept,
      recentFiles,
    },
    page.mediaScheme,
  )
  const tellWorker = (name: string, text: string | null) =>
    void ipcRenderer.invoke(KEPT_ELSEWHERE, name, text)
  window.addEventListener('storage', ({ key }) => {
    for (const each of HELD_BY_WORKER)
      if (key === null || key === each) tellWorker(each, readKeptText(each))
  })
  for (const [name, text] of Object.entries(readTextsOfWorker()))
    if (text !== kept[name]) tellWorker(name, text)
  ipcRenderer.on(FORGET, () => void askToForgetEverything())
  if (connectsAgents(page)) letPersonConnectAgent(page)
  if (settings)
    await applySettings(settings, async (viewing) => {
      if (viewing) lockDocument()
    })
  if (isEmbedded && name) document.title = name
  await page.preload()
  await page.renderer()
}
