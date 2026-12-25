import { ipcRenderer } from '../runtime/electron-renderer'
import { startPage } from '../runtime/page'

ipcRenderer.answerInPage('app:get-ai-panel-prefs', async () => ({ showAiSidebar: false }))

void startPage({
  worker: new Worker(new URL('./sheets.worker.ts', import.meta.url), {
    type: 'module',
    name: 'sheets-main',
  }),
  preload: () => import('../../apps/sheets/src/preload/index'),
  renderer: () => import('./sheets-renderer'),
  unsavedEdits: 'reported by the worker',
})
