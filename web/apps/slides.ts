import { ipcRenderer } from '../runtime/electron-renderer'
import { workerName } from '../runtime/language'
import { runApplicationMenuFromUnusedKeys } from '../runtime/menu-keys'
import { startPage } from '../runtime/page'
import { useClipboard } from './slides-clipboard'
import { finishTyping, isTextUnfinished } from './slides-typing'

ipcRenderer.answerInPage('slides:native-clipboard', useClipboard)
for (const channel of ['slides:open', 'slides:open-path', 'slides:new-from-template'])
  ipcRenderer.holdUntil(channel, finishTyping)
runApplicationMenuFromUnusedKeys()

void startPage({
  worker: new Worker(new URL('./slides.worker.ts', import.meta.url), {
    type: 'module',
    name: workerName,
  }),
  preload: () => import('../../apps/slides/src/preload/index'),
  renderer: () => import('./slides-renderer'),
  mediaScheme: 'genoffice-slide-media:',
  unsavedEdits: isTextUnfinished,
})
