import { LAZY_MEDIA_SCHEME } from '@genoffice/docx-engine/lazy-media'
import { ipcRenderer } from '../runtime/electron-renderer'
import { startPage } from '../runtime/page'

void startPage({
  worker: new Worker(new URL('./docs.worker.ts', import.meta.url), {
    type: 'module',
    name: 'docs-main',
  }),
  preload: () => import('../../apps/docs/src/preload/index'),
  renderer: () => import('../../apps/docs/src/renderer/main'),
  mediaScheme: `${LAZY_MEDIA_SCHEME}:`,
  hasUnsavedEdits() {
    const state = ipcRenderer.askSync('docs:close-check', 'docs:close-check-result')
    return (state as { dirty: boolean } | undefined)?.dirty ?? false
  },
})
