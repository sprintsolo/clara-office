import { LAZY_MEDIA_SCHEME } from '@genoffice/docx-engine/lazy-media'
import { ipcRenderer } from '../runtime/electron-renderer'
import { workerName } from '../runtime/language'
import { runApplicationMenuFromUnusedKeys } from '../runtime/menu-keys'
import { startPage } from '../runtime/page'
import { copyPicture } from './docs-picture-copy'
import { printSheetsOnOwnPaper } from './docs-print'
import './docs-font-list'

ipcRenderer.answerInPage('docs:copy-image-to-clipboard', copyPicture)
ipcRenderer.answerInPage('docs:font-metrics', async (family) =>
  (await import('./docs-font-metrics')).measureInstalledFont(family!),
)
ipcRenderer.answerInPage('docs:print', printSheetsOnOwnPaper)
runApplicationMenuFromUnusedKeys()

void startPage({
  worker: new Worker(new URL('./docs.worker.ts', import.meta.url), {
    type: 'module',
    name: workerName,
  }),
  preload: () => import('../../apps/docs/src/preload/index'),
  renderer: () => import('./docs-renderer'),
  mediaScheme: `${LAZY_MEDIA_SCHEME}:`,
  editsUnknownToWorker() {
    const state = ipcRenderer.askSync('docs:close-check', 'docs:close-check-result')
    return (state as { dirty: boolean } | undefined)?.dirty ?? false
  },
})
