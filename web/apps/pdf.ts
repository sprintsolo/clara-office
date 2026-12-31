import { ipcRenderer } from '../runtime/electron-renderer'
import { didApplicationTakeFailure, documentWasRead } from '../runtime/given-document'
import { workerName } from '../runtime/language'
import { runApplicationMenuFromUnusedKeys } from '../runtime/menu-keys'
import { startPage } from '../runtime/page'
import { openLinksOfPages } from './pdf-links'
import { whatPdfShows } from './pdf-shown'
import './pdf-print'
import { refusalsIn } from './refusals'
import './pdf-without-ai.css'

const refusals = refusalsIn('PDF')

ipcRenderer.answerInPage('app:get-ai-panel-prefs', async () => ({ showAiSidebar: false }))
ipcRenderer.answerInPage('pdf:collect-garbage', async () => {})
openLinksOfPages()
runApplicationMenuFromUnusedKeys()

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
  isEdited: () => false,
  showsGivenOrEmptyDocument: isGivenDocumentSettled,
})
