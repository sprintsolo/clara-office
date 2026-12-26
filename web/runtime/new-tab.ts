/** Opens another editor tab of the browser and gives it a document, which it takes from this one. */
import { showMessage } from './dialog'
import { language } from './language'
import { handOver } from './saved-files'

const LABELS = {
  en: {
    blocked: 'The document did not open in a new tab',
    allow: 'The browser may have blocked the tab.',
    lost: 'The document did not arrive',
    again: 'The tab that opened this one is no longer there. Open the document from it again.',
    open: 'Open in New Tab',
    download: 'Download',
    cancel: 'Cancel',
  },
  ko: {
    blocked: '문서가 새 탭에서 열리지 않았습니다',
    allow: '브라우저가 새 탭을 막았을 수 있습니다.',
    lost: '문서를 받지 못했습니다',
    again: '이 탭을 연 탭이 닫혔거나 바뀌었습니다. 그 문서에서 다시 열어 주세요.',
    open: '새 탭에서 열기',
    download: '내려받기',
    cancel: '취소',
  },
}
const labels = LABELS[language.startsWith('ko') ? 'ko' : 'en']

/** Without a name it is an unsaved document, without bytes a blank one. */
export interface HandedDocument {
  name: string
  bytes: Uint8Array | null
}

const PARAMETER = 'handed'
const waiting = new Map<string, () => HandedDocument>()
let nextId = 0

type Opener = Window & { takeHandedDocument?(id: string): HandedDocument | undefined }
;(window as Opener).takeHandedDocument = (id) => waiting.get(id)?.()

/** The page of a browser error belongs to no site, so its address cannot be read. */
function isGone(tab: Window): boolean {
  try {
    return tab.closed || !tab.location.href
  } catch {
    return true
  }
}

function openTab(document: HandedDocument): Promise<boolean> {
  const id = String(++nextId)
  const tab = window.open(`?${new URLSearchParams({ lang: language, [PARAMETER]: id })}`)
  if (!tab) return Promise.resolve(false)
  return new Promise((resolve) => {
    const settle = (arrived: boolean) => {
      clearInterval(watch)
      waiting.delete(id)
      resolve(arrived)
    }
    const watch = setInterval(() => isGone(tab) && settle(false), 500)
    waiting.set(id, () => {
      settle(true)
      return document
    })
  })
}

/** Resolves whether a tab took the document. `downloadAs` offers it as a file when none did. */
export async function openInNewTab(
  document: HandedDocument,
  downloadAs?: string,
): Promise<boolean> {
  while (!(await openTab(document))) {
    const { response } = await showMessage({
      message: labels.blocked,
      detail: labels.allow,
      buttons: [downloadAs ? labels.download : labels.cancel, labels.open],
      defaultId: 1,
      cancelId: 0,
    })
    if (response === 1) continue
    if (downloadAs) handOver({ name: downloadAs, bytes: document.bytes! })
    return false
  }
  return true
}

/** Takes the document this tab was opened for, and its number out of the address. */
export function takeDocument(query: URLSearchParams): HandedDocument | undefined {
  const id = query.get(PARAMETER)
  if (!id) return undefined
  query.delete(PARAMETER)
  const opener = window.opener as Opener | null
  const document = opener && !isGone(opener) ? opener.takeHandedDocument?.(id) : undefined
  if (!document) void showMessage({ message: labels.lost, detail: labels.again })
  return document
}
