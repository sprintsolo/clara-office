import { startPage } from '../runtime/page'
import './slides-local-fonts'

void startPage({
  worker: new Worker(new URL('./slides.worker.ts', import.meta.url), {
    type: 'module',
    name: 'slides-main',
  }),
  preload: () => import('../../apps/slides/src/preload/index'),
  renderer: () => import('./slides-renderer'),
  mediaScheme: 'genoffice-slide-media:',
  unsavedEdits: 'reported by the worker',
})
