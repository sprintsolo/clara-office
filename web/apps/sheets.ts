import { OPENABLE_FAMILIES } from '@genoffice/electron-utils/openable-files'
import { spellcheckEnabled } from '../../apps/sheets/src/renderer/spellcheck-pref'
import { installCarlitoFonts, prefetchCarlitoFonts } from '../runtime/carlito-fonts'
import { installDomSpelling } from '../runtime/dom-spell'
import { ipcRenderer, setSpellBackend } from '../runtime/electron-renderer'
import { workerName } from '../runtime/language'
import { runApplicationMenuFromUnusedKeys } from '../runtime/menu-keys'
import { startPage } from '../runtime/page'
import type { AnswersToAgent } from '../runtime/protocol'
import { getWordSuggestions, isWordMisspelled } from '../runtime/spell'
import { connectSheetsClipboard } from './sheets-clipboard'
import { isPainted, startOfficeSpellingAfterFirstPaint } from './office-spelling'
import { refusalsIn } from './refusals'

ipcRenderer.answerInPage('app:get-ai-panel-prefs', async () => ({ showAiSidebar: false }))
setSpellBackend({ isWordMisspelled, getWordSuggestions })
const domSpelling = installDomSpelling({
  shouldCheck: (element) => !element.closest('#univer-container'),
  isEnabled: () => spellcheckEnabled(),
})
const GRID = 'canvas[id^=univer-sheet-main-canvas]'
const isBusy = () => document.querySelector('[aria-busy="true"]') !== null
startOfficeSpellingAfterFirstPaint({
  isReady: () => !isBusy() && isPainted(GRID),
  onLanguageReady: () => domSpelling.refresh(),
  onDictionaryChange: () => domSpelling.refresh(),
})
runApplicationMenuFromUnusedKeys()
connectSheetsClipboard()

let finishTyping = async () => {}
let showViewing = (_viewing: boolean) => {}
let answersToAgent: AnswersToAgent
prefetchCarlitoFonts()
void startPage({
  editor: 'excel',
  worker: new Worker(new URL('./sheets.worker.ts', import.meta.url), {
    type: 'module',
    name: workerName,
  }),
  preload: () => import('../../apps/sheets/src/preload/index'),
  async renderer() {
    await installCarlitoFonts()
    const { answersToAgent: answers, finishCell, holdJournal } = await import('./sheets-renderer')
    answersToAgent = answers
    finishTyping = finishCell
    showViewing = holdJournal
  },
  openableExtensions: OPENABLE_FAMILIES.xlsx,
  refusals: refusalsIn('Excel'),
  isEdited: () => false,
  finishTyping: () => finishTyping(),
  showViewing: async (viewing) => showViewing(viewing),
  answersToAgent: () => answersToAgent,
  showsGivenOrEmptyDocument: () => !isBusy() && document.querySelector(GRID) !== null,
})
