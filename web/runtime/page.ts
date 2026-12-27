import { LARGEST_FILE, REASONS, type refusalsIn } from '../apps/refusals'
import type { EmbedErrorCode } from '../embed/embed'
import {
  createChildWindowHost,
  isChildWindow,
  takeChildWindowPort,
  type ChildWindowCallbacks,
} from './child-windows'
import {
  askFileName,
  pickFiles,
  showMessage,
  coverPageForGood,
  type Filter,
  type MessageOptions,
} from './dialog'
import { connect, connectPort, sendFile, untilReady } from './electron-renderer'
import { isEmbedded, untilApplicationConnects, type Application } from './embedded'
import {
  didApplicationTakeFailure,
  documentWasRead,
  onDocumentFailure,
  wasDocumentRead,
} from './given-document'
import { guardImeEnter } from './ime-enter'
import { language } from './language'
import { takeHandover, type HandedDocument } from './new-tab'
import { deliverInsteadOfDownloading, handOver, hasUndeliveredFile } from './saved-files'
import { extractVideoPoster, type VideoPosterRequest } from './video-poster'

const LABELS = {
  en: {
    title: 'Save as',
    save: 'Save',
    cancel: 'Cancel',
    lostWindow: 'This window is no longer connected',
    lostWindowDetail: 'Open it again from the editor window.',
  },
  ko: {
    title: '다른 이름으로 저장',
    save: '저장',
    cancel: '취소',
    lostWindow: '이 창의 연결이 끊어졌습니다',
    lostWindowDetail: '편집기 창에서 다시 열어 주세요.',
  },
}

export interface EditorPage {
  worker: Worker | (() => Worker)
  preload(): Promise<unknown>
  renderer(): Promise<unknown>
  mediaScheme?: `${string}:`
  editsUnknownToWorker?(): boolean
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
}

export async function startPage(page: EditorPage): Promise<void> {
  const query = new URLSearchParams(location.search)
  if (isChildWindow(query)) {
    const labels = LABELS[language.startsWith('ko') ? 'ko' : 'en']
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

const POLL_MS = 50

async function openForApplication(
  page: EditorPage,
  main: MainProcess,
  query: URLSearchParams,
  { document: given, opened, openFailed, store }: Application,
): Promise<void> {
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
  if (given !== 'new')
    onDocumentFailure(({ reason = 'damaged', title, detail }) => fail(reason, title, detail))
  try {
    await openPage(page, main, query, { name, bytes })
  } catch (error) {
    fail('failed', refusals.title, String(error))
    throw error
  }
  while (!isSettled && !page.showsGivenOrEmptyDocument())
    await new Promise((done) => setTimeout(done, POLL_MS))
  if (isSettled) return
  if (given !== 'new' && !wasDocumentRead()) return refuse('canceled')
  isSettled = true
  opened()
}

async function openPage(
  page: EditorPage,
  { worker, ready }: MainProcess,
  query: URLSearchParams,
  { name, bytes }: Start,
): Promise<void> {
  const labels = LABELS[language.startsWith('ko') ? 'ko' : 'en']
  // The renderer reads these the way it does inside a tab of GenOffice's shell.
  query.set('mode', 'tab')
  query.set('openingWorkbook', '1')
  history.replaceState(null, '', `?${query}`)

  guardImeEnter()

  let unsaved = false
  window.addEventListener('beforeunload', (event) => {
    if (unsaved || hasUndeliveredFile() || page.editsUnknownToWorker?.()) event.preventDefault()
  })

  const childWindows = createChildWindowHost(
    (message, transfer = []) => worker.postMessage(message, transfer),
    page.childWindows,
  )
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
        const chosen = await askFileName(defaultPath.split('/').pop() ?? '', filters, labels)
        return { canceled: chosen === null, filePath: chosen === null ? '' : `/work/${chosen}` }
      },
      async external(options) {
        window.open((options as { url: string }).url, '_blank', 'noopener,noreferrer')
      },
      'video-poster': (options) => extractVideoPoster(options as VideoPosterRequest),
    },
    { name, bytes, language, systemLocale: navigator.language, embedded: isEmbedded },
    page.mediaScheme,
  )
  await page.preload()
  await page.renderer()
}
