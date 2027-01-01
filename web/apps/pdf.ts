import { ipcRenderer } from '../runtime/electron-renderer'
import { didApplicationTakeFailure, documentWasRead } from '../runtime/given-document'
import { workerName } from '../runtime/language'
import { openInNewTab } from '../runtime/new-tab'
import { startPage } from '../runtime/page'
import { OPEN_EMPTY_PDF } from '../runtime/pdf-channels'
import { runPdfMenuFromKeys } from './pdf-keys'
import { openLinksOfPages } from './pdf-links'
import { whatPdfShows } from './pdf-shown'
import './pdf-print'
import { finishTyping, isTextUnfinished } from './pdf-typing'
import { refusalsIn } from './refusals'
import './pdf-form-layer.css'
import './pdf-notices.css'
import './pdf-without-ai.css'

const refusals = refusalsIn('PDF')

ipcRenderer.answerInPage('app:get-ai-panel-prefs', async () => ({ showAiSidebar: false }))
ipcRenderer.answerInPage('pdf:collect-garbage', async () => {})
ipcRenderer.on(OPEN_EMPTY_PDF, () => void openInNewTab({ kind: 'blank' }))
openLinksOfPages()
runPdfMenuFromKeys()

function isGivenDocumentSettled(): boolean {
  const shown = whatPdfShows()
  if (shown === 'document') documentWasRead()
  if (shown === 'failure')
    didApplicationTakeFailure({
      reason: 'damaged',
      file: '',
      title: refusals.title,
      detail: refusals.unreadable,
    })
  return shown === 'document' || shown === 'nothing'
}

void startPage({
  editor: 'pdf',
  worker: () =>
    new Worker(new URL('./pdf.worker.ts', import.meta.url), { type: 'module', name: workerName }),
  async preload() {
    await import('../../apps/pdf/src/preload/index')
  },
  renderer: () => import('./pdf-renderer'),
  openableExtensions: ['pdf'],
  refusals,
  isEdited: isTextUnfinished,
  finishTyping,
  answersToAgent: () => ({
    run: async (command) => (await import('./pdf-agent-page')).runInEditor(command),
  }),
  showsGivenOrEmptyDocument: isGivenDocumentSettled,
})
