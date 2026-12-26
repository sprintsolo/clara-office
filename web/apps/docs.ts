import { LAZY_MEDIA_SCHEME } from '@genoffice/docx-engine/lazy-media'
import { OPENABLE_EXTENSIONS } from '@genoffice/electron-utils/openable-files'
import enAffUrl from 'spelling:en.aff'
import enDicUrl from 'spelling:en.dic'
import koAffUrl from 'spelling:ko.aff'
import koDicUrl from 'spelling:ko.dic'
import hunspellWasmUrl from 'hunspell-wasm/wasm/hunspell.wasm?url'
import { ipcRenderer, setSpellBackend } from '../runtime/electron-renderer'
import { language, workerName } from '../runtime/language'
import { openOnlyWebAndMailLinks } from '../runtime/links'
import { runApplicationMenuFromUnusedKeys } from '../runtime/menu-keys'
import { openInNewTab, openInNewTabOrDownload, type HandedDocument } from '../runtime/new-tab'
import { startPage } from '../runtime/page'
import {
  getSpellLanguages,
  getWordSuggestions,
  isWordMisspelled,
  setSpellLanguages,
  startSpelling,
  updateSpellWord,
} from '../runtime/spell'
import { copyPicture } from './docs-picture-copy'
import { printSheetsOnOwnPaper } from './docs-print'
import { NO_PICTURE_FROM_ANOTHER_SITE } from './docs-refusals-to-agents'
import './docs-font-list'
import { declareFontsOfOtherNames } from './second-names'

const SPELL_FAILED_TEXT = language.startsWith('ko')
  ? '사전을 불러오지 못해 맞춤법을 검사할 수 없습니다.'
  : 'Spelling cannot be checked because the dictionary could not be loaded.'

let respellPending = false
let respellFrame = 0
let respellAttempts = 0
let respellChannel: { payload: string; consume(): boolean } | null = null

function flushRespell(): void {
  respellFrame = 0
  if (!respellPending) return
  if (respellChannel && document.querySelector('.doc-page')) {
    ipcRenderer.emit('menu:command', {}, 'spell-add-word', respellChannel.payload)
    if (respellChannel.consume()) {
      respellPending = false
      respellAttempts = 0
      return
    }
    if (++respellAttempts >= 60) {
      respellPending = false
      respellAttempts = 0
      return
    }
  } else if (!respellChannel) {
    return
  }
  respellFrame = requestAnimationFrame(flushRespell)
}

function triggerRespell(): void {
  respellPending = true
  respellAttempts = 0
  if (respellChannel && !respellFrame) respellFrame = requestAnimationFrame(flushRespell)
}

function showSpellingUnavailableNotice(): void {
  if (document.querySelector('.clara-spell-unavailable')) return
  const banner = document.createElement('div')
  banner.className = 'clara-spell-unavailable'
  banner.setAttribute('role', 'status')
  Object.assign(banner.style, {
    position: 'fixed',
    right: '16px',
    bottom: '34px',
    zIndex: '900',
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    padding: '8px 12px',
    borderRadius: '6px',
    background: '#2b2b2b',
    color: '#fff',
    fontSize: '12px',
    boxShadow: '0 2px 10px rgba(0, 0, 0, 0.2)',
  })
  const text = document.createElement('span')
  text.textContent = SPELL_FAILED_TEXT
  const dismiss = document.createElement('button')
  dismiss.type = 'button'
  dismiss.textContent = '×'
  dismiss.setAttribute('aria-label', language.startsWith('ko') ? '닫기' : 'Close')
  Object.assign(dismiss.style, {
    border: 'none',
    background: 'transparent',
    color: 'inherit',
    cursor: 'pointer',
    fontSize: '14px',
    lineHeight: '1',
    padding: '0 2px',
  })
  dismiss.addEventListener('click', () => banner.remove())
  banner.append(text, dismiss)
  document.body.append(banner)
}

setSpellBackend({
  isWordMisspelled,
  getWordSuggestions,
  onWordChange(word, known, persist) {
    updateSpellWord(word, known, persist)
    triggerRespell()
  },
})

ipcRenderer.answerInPage('docs:spell-languages', async () => getSpellLanguages())
ipcRenderer.answerInPage('docs:spell-set-languages', async (languages) =>
  setSpellLanguages(languages),
)

const addressOf = (url: string): string => new URL(url, location.href).href
startSpelling(
  {
    wasm: addressOf(hunspellWasmUrl),
    dictionaries: {
      'en-US': { affUrl: addressOf(enAffUrl), dicUrl: addressOf(enDicUrl) },
      ko: { affUrl: addressOf(koAffUrl), dicUrl: addressOf(koDicUrl) },
    },
  },
  {
    onLanguageReady: triggerRespell,
    onDictionaryChange: triggerRespell,
    onFailed: showSpellingUnavailableNotice,
  },
)

let contextMenuClaimed = false
ipcRenderer.on('sync-send', (channel: unknown) => {
  if (channel === 'docs:context-menu-claim') contextMenuClaimed = true
})
const hasNoMenuOnTheDesktop = (target: EventTarget | null) =>
  target instanceof Element &&
  target.closest('.editor-scroll, .split-pane') !== null &&
  !(target instanceof HTMLElement && target.isContentEditable) &&
  !target.matches('input, textarea, img') &&
  getSelection()!.isCollapsed
const isLink = (target: EventTarget | null) =>
  target instanceof Element && target.closest('a[href]') !== null
window.addEventListener('contextmenu', (event) => {
  if (!contextMenuClaimed && !hasNoMenuOnTheDesktop(event.target) && !isLink(event.target)) return
  contextMenuClaimed = false
  event.preventDefault()
})

ipcRenderer.answerInPage('docs:copy-image-to-clipboard', copyPicture)
if (navigator.clipboard?.read) {
  const readClipboard = navigator.clipboard.read.bind(navigator.clipboard) as (formats?: {
    unsanitized?: string[]
  }) => Promise<ClipboardItems>
  navigator.clipboard.read = (() =>
    readClipboard({ unsanitized: ['text/html'] }).catch((error: unknown) => {
      if (
        error instanceof TypeError ||
        (error instanceof DOMException && error.name === 'NotSupportedError')
      )
        return readClipboard()
      throw error
    })) as typeof navigator.clipboard.read
}
ipcRenderer.answerInPage('docs:font-metrics', async (family) => {
  void declareFontsOfOtherNames([family!])
  return (await import('./docs-font-metrics')).measureInstalledFont(family!)
})
ipcRenderer.answerInPage('ai:fetch-image', async () => {
  throw new Error(NO_PICTURE_FROM_ANOTHER_SITE)
})
ipcRenderer.answerInPage('docs:print', printSheetsOnOwnPaper)

const RESULT = language.startsWith('ko') ? '비교 결과.docx' : 'Comparison result.docx'
const neverSayThatItOpened = () => new Promise<never>(() => {})
const openResult = async (result: Uint8Array) => {
  const bytes = (await ipcRenderer.invoke('docs:put-pictures-in', result)) as Uint8Array
  const outcome = await openInNewTabOrDownload({ kind: 'untitled', bytes }, RESULT)
  if (outcome === 'downloaded') await neverSayThatItOpened()
}
ipcRenderer.answerInPage('docs:open-result-tab', openResult)
ipcRenderer.on('docs:open-in-new-tab', (_event: unknown, document: HandedDocument) => {
  void openInNewTab(document)
})

const finishTypingInTables = () => window.dispatchEvent(new Event('ai-docs-commit-tables'))
ipcRenderer.on('docs:close-check', finishTypingInTables)
runApplicationMenuFromUnusedKeys()
openOnlyWebAndMailLinks()
;(OPENABLE_EXTENSIONS as string[]).push('dotx')

void startPage({
  worker: new Worker(new URL('./docs.worker.ts', import.meta.url), {
    type: 'module',
    name: workerName,
  }),
  preload: () => import('../../apps/docs/src/preload/index'),
  renderer: async () => {
    const renderer = await import('./docs-renderer')
    respellChannel = {
      payload: renderer.RESPELL_COMMAND_PAYLOAD,
      consume: renderer.consumeRespellHandled,
    }
    if (respellPending && !respellFrame) respellFrame = requestAnimationFrame(flushRespell)
    return renderer
  },
  mediaScheme: `${LAZY_MEDIA_SCHEME}:`,
  editsUnknownToWorker() {
    const state = ipcRenderer.askSync('docs:close-check', 'docs:close-check-result')
    return (state as { dirty: boolean } | undefined)?.dirty ?? false
  },
})
