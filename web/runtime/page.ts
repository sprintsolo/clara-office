/**
 * The page around an editor. Alone it opens `?file=<same-origin url>`, or a new document. With `?embed` the application
 * around it gives the document and takes the files.
 */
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
  showNotice,
  type Filter,
  type MessageOptions,
} from './dialog'
import { connect, connectPort, sendFile } from './electron-renderer'
import { isEmbedded, untilApplicationConnects, type Application } from './embedded'
import {
  documentFailed,
  documentWasRead,
  onDocumentFailure,
  wasDocumentRead,
} from './given-document'
import { guardImeEnter } from './ime-enter'
import { language } from './language'
import { takeHandover, type HandedDocument } from './new-tab'
import { deliverFiles, handOver } from './saved-files'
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
  /** Of the files that the page can be opened with. */
  extensions: readonly string[]
  refusals: ReturnType<typeof refusalsIn>
  /** The editor shows a document, be it the given one or an empty one in its place. */
  isShown(): boolean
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
  if (isEmbedded) return openForApplication(page, query, await untilApplicationConnects())
  const handover = takeHandover(query)
  try {
    const start = await startOf(query.get('file'), handover?.document)
    await openPage(page, startWorker(page), query, start)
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
  query: URLSearchParams,
  { document: given, opened, openFailed, store }: Application,
): Promise<void> {
  const { refusals } = page
  const worker = startWorker(page)
  let isSettled = false
  /** An empty document in the place of the given one could be saved over it, so the editor ends. */
  function fail(code: EmbedErrorCode, title: string, message: string): boolean {
    if (isSettled) return false
    isSettled = true
    worker.terminate()
    openFailed(code, message)
    showNotice(title, message)
    return true
  }
  const refuse = (why: 'otherKind' | 'tooLarge' | 'canceled') =>
    void fail(REASONS[why], refusals.title, refusals[why])

  // A slash would name a folder on the in-memory disk.
  const name = given === 'new' ? '' : given.name.replace(/[/\\]/g, '-')
  const bytes = given === 'new' ? null : given.bytes
  if (bytes) {
    if (!page.extensions.includes(name.slice(name.lastIndexOf('.') + 1).toLowerCase()))
      return refuse('otherKind')
    if (bytes.byteLength > LARGEST_FILE) return refuse('tooLarge')
  }
  deliverFiles(store)
  if (given !== 'new')
    onDocumentFailure(({ reason = 'damaged', title, detail }) => fail(reason, title, detail))
  try {
    await openPage(page, worker, query, { name, bytes })
  } catch (error) {
    fail('failed', refusals.title, String(error))
    throw error
  }
  while (!isSettled && !page.isShown()) await new Promise((done) => setTimeout(done, POLL_MS))
  if (isSettled) return
  if (given !== 'new' && !wasDocumentRead()) return refuse('canceled')
  isSettled = true
  opened()
}

const startWorker = ({ worker }: EditorPage): Worker =>
  typeof worker === 'function' ? worker() : worker

async function openPage(
  page: EditorPage,
  worker: Worker,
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
    if (unsaved || page.editsUnknownToWorker?.()) event.preventDefault()
  })

  const childWindows = createChildWindowHost(
    (message, transfer = []) => worker.postMessage(message, transfer),
    page.childWindows,
  )
  await connect(
    worker,
    {
      saved: handOver,
      unsaved(value) {
        unsaved = value
      },
      documentRead: documentWasRead,
      openFailed(failure) {
        const { file, title, detail } = failure
        if (!documentFailed(failure))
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
