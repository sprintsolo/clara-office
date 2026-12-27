/**
 * The standalone page around an editor: opens `?file=<same-origin url>`, or a new document where the editor can.
 */
import {
  createChildWindowHost,
  isChildWindow,
  takeChildWindowPort,
  type ChildWindowCallbacks,
} from './child-windows'
import { askFileName, pickFiles, showMessage, type Filter, type MessageOptions } from './dialog'
import { connect, connectPort, sendFile } from './electron-renderer'
import { guardImeEnter } from './ime-enter'
import { language } from './language'
import { takeHandover, type HandedDocument } from './new-tab'
import { handOver } from './saved-files'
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
  const handover = takeHandover(query)
  try {
    await openPage(page, query, handover?.document)
    handover?.finish(true)
  } catch (error) {
    handover?.finish(false)
    throw error
  }
}

async function openPage(
  page: EditorPage,
  query: URLSearchParams,
  handed: HandedDocument = { kind: 'blank' },
): Promise<void> {
  const source = query.get('file')
  const labels = LABELS[language.startsWith('ko') ? 'ko' : 'en']

  let bytes = handed.kind === 'blank' ? null : (handed.bytes.slice().buffer as ArrayBuffer)
  if (source) {
    const response = await fetch(source)
    if (!response.ok) throw new Error(`cannot open ${source}: HTTP ${response.status}`)
    bytes = await response.arrayBuffer()
  }
  // The renderer reads these the way it does inside a tab of GenOffice's shell.
  query.set('mode', 'tab')
  query.set('openingWorkbook', '1')
  history.replaceState(null, '', `?${query}`)

  guardImeEnter()

  let unsaved = false
  window.addEventListener('beforeunload', (event) => {
    if (unsaved || page.editsUnknownToWorker?.()) event.preventDefault()
  })

  const name = source
    ? decodeURIComponent(new URL(source, location.href).pathname.split('/').pop()!)
    : handed.kind === 'file'
      ? handed.name
      : ''
  const worker = typeof page.worker === 'function' ? page.worker() : page.worker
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
      openFailed({ file, title, detail }) {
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
    { name, bytes, language, systemLocale: navigator.language },
    page.mediaScheme,
  )
  await page.preload()
  await page.renderer()
}
