/**
 * The standalone page around an editor: opens `?file=<same-origin url>`, or a new document where the editor can, and
 * hands every saved file to the browser as a download.
 */
import { askFileName, pickFiles, showMessage, type Filter, type MessageOptions } from './dialog'
import { connect, sendFile, type SavedFile } from './electron-renderer'

const LABELS = {
  en: { title: 'Save as', save: 'Save', cancel: 'Cancel' },
  ko: { title: '다른 이름으로 저장', save: '저장', cancel: '취소' },
}

function download({ name, bytes }: SavedFile): void {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart]))
  Object.assign(document.createElement('a'), { href: url, download: name }).click()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

/** Works for a few seconds after a key press or a click, also where `navigator.clipboard` is missing. */
function copyHtml(html: string): boolean {
  let copied = false
  const write = (event: ClipboardEvent) => {
    event.preventDefault()
    event.stopImmediatePropagation()
    event.clipboardData!.setData('text/html', html)
    copied = true
  }
  window.addEventListener('copy', write, { capture: true })
  try {
    return document.execCommand('copy') && copied
  } finally {
    window.removeEventListener('copy', write, { capture: true })
  }
}

export interface EditorPage {
  worker: Worker
  preload(): Promise<unknown>
  renderer(): Promise<unknown>
  mediaScheme?: `${string}:`
  unsavedEdits: 'reported by the worker' | (() => boolean)
}

export async function startPage(page: EditorPage): Promise<void> {
  const query = new URLSearchParams(location.search)
  const source = query.get('file')
  const language = query.get('lang') ?? navigator.language
  const labels = LABELS[language.startsWith('ko') ? 'ko' : 'en']

  let bytes: ArrayBuffer | null = null
  if (source) {
    const response = await fetch(source)
    if (!response.ok) throw new Error(`cannot open ${source}: HTTP ${response.status}`)
    bytes = await response.arrayBuffer()
  }
  // The renderer reads these the way it does inside a tab of GenOffice's shell.
  query.set('mode', 'tab')
  query.set('openingWorkbook', '1')
  history.replaceState(null, '', `?${query}`)

  let unsaved = false
  window.addEventListener('beforeunload', (event) => {
    if (typeof page.unsavedEdits === 'function' ? page.unsavedEdits() : unsaved)
      event.preventDefault()
  })

  const name = source
    ? decodeURIComponent(new URL(source, location.href).pathname.split('/').pop()!)
    : ''
  await connect(
    page.worker,
    {
      saved: download,
      unsaved(value) {
        unsaved = value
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
      copy: async (options) => copyHtml((options as { html: string }).html),
      async external(options) {
        window.open((options as { url: string }).url, '_blank', 'noopener,noreferrer')
      },
    },
    { name, bytes, language },
    page.mediaScheme,
  )
  await page.preload()
  await page.renderer()
}
