import { LAZY_MEDIA_SCHEME } from '@genoffice/docx-engine/lazy-media'
import { OPENABLE_EXTENSIONS } from '@genoffice/electron-utils/openable-files'
import {
  addressesLeftOut,
  answerEditorsThatRead,
  watchPastesForPicturesLeftOut,
} from '../runtime/clipboard'
import { doesWordShowDocument } from '../runtime/given-document'
import { ipcRenderer, setSpellBackend } from '../runtime/electron-renderer'
import { language, workerName } from '../runtime/language'
import { openOnlyWebAndMailLinks } from '../runtime/links'
import { isPasteOfTextOnly, runApplicationMenuFromUnusedKeys } from '../runtime/menu-keys'
import { openInNewTab, openInNewTabOrDownload, type HandedDocument } from '../runtime/new-tab'
import { startPage } from '../runtime/page'
import type { AnswersToAgent } from '../runtime/protocol'
import {
  getSpellLanguages,
  getWordSuggestions,
  isWordMisspelled,
  setSpellLanguages,
  updateSpellWord,
} from '../runtime/spell'
import { isViewing } from '../runtime/viewing'
import { connectDocsClipboard, copyPicture } from './docs-clipboard'
import { printSheetsOnOwnPaper } from './docs-print'
import { NO_PICTURE_FROM_ANOTHER_SITE } from './docs-refusals-to-agents'
import './docs-font-list'
import { isPainted, startOfficeSpellingAfterFirstPaint } from './office-spelling'
import { REFUSALS } from './docs-refusals'
import { declareFontsOfOtherNames } from './second-names'

let respellPending = false
let respellFrame = 0
let respellTimer: ReturnType<typeof setTimeout> | null = null
let respellAttempts = 0
let lastScrollAt = 0
const RESPELL_AFTER_SCROLL_MS = 250
let respellChannel: { payload: string; consume(): boolean } | null = null
let isStreaming: (() => boolean) | null = null
let isEdited = () => false
let showViewing: (() => Promise<void>) | undefined
let answersToAgent: AnswersToAgent

document.addEventListener(
  'scroll',
  ({ target }) => {
    if (
      target instanceof Element &&
      (target.classList.contains('editor-scroll') || target.classList.contains('split-pane-scroll'))
    ) {
      lastScrollAt = performance.now()
    }
  },
  { capture: true, passive: true },
)

function scheduleRespell(): void {
  if (respellPending && !respellFrame) respellFrame = requestAnimationFrame(flushRespell)
}

function flushRespell(): void {
  respellFrame = 0
  if (!respellPending) return
  if (lastScrollAt > 0) {
    const remaining = RESPELL_AFTER_SCROLL_MS - (performance.now() - lastScrollAt)
    if (remaining > 0) {
      if (respellTimer === null) {
        respellTimer = setTimeout(() => {
          respellTimer = null
          scheduleRespell()
        }, remaining)
      }
      return
    }
  }
  if (!respellChannel) return
  if (document.querySelector('.doc-page')) {
    ipcRenderer.emit('menu:command', {}, 'spell-add-word', respellChannel.payload)
    if (respellChannel.consume()) {
      respellPending = false
      respellAttempts = 0
      return
    }
  }
  if (++respellAttempts >= 60) {
    respellPending = false
    respellAttempts = 0
    return
  }
  respellFrame = requestAnimationFrame(flushRespell)
}

function triggerRespell(): void {
  respellPending = true
  respellAttempts = 0
  if (respellChannel) scheduleRespell()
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

startOfficeSpellingAfterFirstPaint({
  isReady: () =>
    Boolean(isStreaming && !isStreaming()) &&
    isPainted('.editor-scroll:not(.start-screen-host) .ProseMirror.doc-page'),
  onLanguageReady: triggerRespell,
  onDictionaryChange: triggerRespell,
})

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
connectDocsClipboard()
watchPastesForPicturesLeftOut()
answerEditorsThatRead()
ipcRenderer.answerInPage('docs:font-metrics', async (family) => {
  void declareFontsOfOtherNames([family!])
  return (await import('./docs-font-metrics')).measureInstalledFont(family!)
})
ipcRenderer.answerInPage('ai:fetch-image', async (address: string) => {
  if (addressesLeftOut.has(address)) return null
  throw new Error(NO_PICTURE_FROM_ANOTHER_SITE)
})
ipcRenderer.answerInPage('docs:print', printSheetsOnOwnPaper)

const neverSayThatItOpened = () => new Promise<never>(() => {})
const openResult = async (result: Uint8Array) => {
  const bytes = (await ipcRenderer.invoke('docs:put-pictures-in', result)) as Uint8Array
  const name = language.startsWith('ko') ? '비교 결과.docx' : 'Comparison result.docx'
  const outcome = await openInNewTabOrDownload({ kind: 'untitled', bytes }, name)
  if (outcome === 'downloaded') await neverSayThatItOpened()
}
ipcRenderer.answerInPage('docs:open-result-tab', openResult)
ipcRenderer.on('docs:open-in-new-tab', (_event: unknown, document: HandedDocument) => {
  void openInNewTab(document)
})

const finishTypingInTables = () => window.dispatchEvent(new Event('ai-docs-commit-tables'))
ipcRenderer.on('docs:close-check', finishTypingInTables)
window.addEventListener(
  'keydown',
  (event) => {
    if (isPasteOfTextOnly(event)) ipcRenderer.emit('docs:paste-plain', {})
  },
  { capture: true },
)
window.addEventListener('keydown', (event) => {
  const closesDialog = document.querySelector('.modal-backdrop:not([data-suspended])') !== null
  if (event.key === 'Escape' && isViewing() && !closesDialog) event.stopImmediatePropagation()
})
runApplicationMenuFromUnusedKeys()
openOnlyWebAndMailLinks()
;(OPENABLE_EXTENSIONS as string[]).push('dotx')

void startPage({
  editor: 'word',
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
    isStreaming = renderer.isStreamingContent
    isEdited = renderer.isWordDocumentEdited
    showViewing = renderer.showWordViewing
    answersToAgent = renderer.answersToAgent
    scheduleRespell()
    return renderer
  },
  mediaScheme: `${LAZY_MEDIA_SCHEME}:`,
  openableExtensions: ['docx'],
  refusals: REFUSALS,
  showsGivenOrEmptyDocument: doesWordShowDocument,
  isEdited: () => isEdited(),
  async finishTyping() {
    finishTypingInTables()
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
  },
  showViewing: async () => showViewing?.(),
  answersToAgent: () => answersToAgent,
  editsUnknownToWorker() {
    const state = ipcRenderer.askSync('docs:close-check', 'docs:close-check-result')
    return (state as { dirty: boolean } | undefined)?.dirty ?? false
  },
})
