import { LAZY_MEDIA_SCHEME } from '@genoffice/docx-engine/lazy-media'
import { OPENABLE_EXTENSIONS } from '@genoffice/electron-utils/openable-files'
import { ipcRenderer } from '../runtime/electron-renderer'
import { workerName } from '../runtime/language'
import { runApplicationMenuFromUnusedKeys } from '../runtime/menu-keys'
import { startPage } from '../runtime/page'
import { copyPicture } from './docs-picture-copy'
import { printSheetsOnOwnPaper } from './docs-print'
import './docs-font-list'
import { declareFontsOfOtherNames } from './second-names'

ipcRenderer.answerInPage('docs:copy-image-to-clipboard', copyPicture)
ipcRenderer.answerInPage('docs:font-metrics', async (family) => {
  void declareFontsOfOtherNames([family!])
  return (await import('./docs-font-metrics')).measureInstalledFont(family!)
})
ipcRenderer.answerInPage('docs:print', printSheetsOnOwnPaper)
const finishTypingInTables = () => window.dispatchEvent(new Event('ai-docs-commit-tables'))
ipcRenderer.on('docs:close-check', finishTypingInTables)
runApplicationMenuFromUnusedKeys()
;(OPENABLE_EXTENSIONS as string[]).push('dotx')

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
