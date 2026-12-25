import { ipcRenderer } from '../runtime/electron-renderer'
import { workerName } from '../runtime/language'
import { runApplicationMenuFromUnusedKeys } from '../runtime/menu-keys'
import { startPage } from '../runtime/page'
import '../runtime/print-dialog.css'

ipcRenderer.answerInPage('app:get-ai-panel-prefs', async () => ({ showAiSidebar: false }))
runApplicationMenuFromUnusedKeys()

void startPage({
  worker: new Worker(new URL('./sheets.worker.ts', import.meta.url), {
    type: 'module',
    name: workerName,
  }),
  preload: () => import('../../apps/sheets/src/preload/index'),
  renderer: () => import('./sheets-renderer'),
})
