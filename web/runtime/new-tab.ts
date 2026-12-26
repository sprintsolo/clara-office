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

export type HandedDocument =
  { kind: 'blank' } | { kind: 'file'; name: string; bytes: Uint8Array } | UntitledDocument
export type UntitledDocument = { kind: 'untitled'; bytes: Uint8Array }

interface Handover {
  document: HandedDocument
  finish(opened: boolean): void
}
const PARAMETER = 'handed'
const waiting = new Map<string, { handover: Handover; taken: boolean }>()
let nextId = 0

type Opener = Window & { takeHandover?(id: string): Handover | undefined }
;(window as Opener).takeHandover = (id) => {
  const entry = waiting.get(id)
  if (entry) entry.taken = true
  return entry?.handover
}

/** The page of a browser error belongs to no site, so nothing of it can be read. */
function readFrom<T>(tab: Window, read: (tab: Window) => T): T | undefined {
  try {
    return tab.closed ? undefined : read(tab)
  } catch {
    return undefined
  }
}
type Stage = 'loading' | 'loaded'
const stageOf = (tab: Window) =>
  readFrom(tab, ({ document }): Stage => {
    const loaded = document.URL !== 'about:blank' && document.readyState === 'complete'
    return loaded ? 'loaded' : 'loading'
  })

function openTab(document: HandedDocument): Promise<boolean> {
  const id = String(++nextId)
  const tab = window.open(`?${new URLSearchParams({ lang: language, [PARAMETER]: id })}`)
  if (!tab) return Promise.resolve(false)
  return new Promise((resolve) => {
    const finish = (opened: boolean) => {
      clearInterval(watch)
      waiting.delete(id)
      resolve(opened)
    }
    const watch = setInterval(() => {
      const stage = stageOf(tab)
      if (!stage || (stage === 'loaded' && !waiting.get(id)?.taken)) finish(false)
    }, 500)
    waiting.set(id, { handover: { document, finish }, taken: false })
  })
}

async function openUnlessDeclined(document: HandedDocument, decline: string): Promise<boolean> {
  while (!(await openTab(document))) {
    const { response } = await showMessage({
      message: labels.blocked,
      detail: labels.allow,
      buttons: [decline, labels.open],
      defaultId: 1,
      cancelId: 0,
    })
    if (response === 0) return false
  }
  return true
}
export const openInNewTab = (document: HandedDocument): Promise<boolean> =>
  openUnlessDeclined(document, labels.cancel)
export async function openInNewTabOrDownload(
  document: UntitledDocument,
  name: string,
): Promise<'opened' | 'downloaded'> {
  if (await openUnlessDeclined(document, labels.download)) return 'opened'
  handOver({ name, bytes: document.bytes })
  return 'downloaded'
}

/** Until then the address keeps the number, so that a tab loaded again gets its document again. */
export function forgetHandover(query: URLSearchParams): void {
  query.delete(PARAMETER)
  history.replaceState(null, '', `?${query}`)
}

export function takeHandover(query: URLSearchParams): Handover | undefined {
  const id = query.get(PARAMETER)
  if (!id) return undefined
  const opener = window.opener as Opener | null
  const handover = opener ? readFrom(opener, () => opener.takeHandover?.(id)) : undefined
  if (!handover) void showMessage({ message: labels.lost, detail: labels.again })
  return handover
}
