import { startPage } from '../runtime/page'

void startPage({
  worker: new Worker(new URL('./slides.worker.ts', import.meta.url), {
    type: 'module',
    name: 'slides-main',
  }),
  preload: () => import('../../apps/slides/src/preload/index'),
  renderer: () => import('../../apps/slides/src/renderer/main'),
  mediaScheme: 'genoffice-slide-media:',
  unsavedEdits: 'reported by the worker',
})
