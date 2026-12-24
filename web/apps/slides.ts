import { startPage } from '../runtime/page'

void startPage(
  new Worker(new URL('./slides.worker.ts', import.meta.url), {
    type: 'module',
    name: 'slides-main',
  }),
  () => import('../../apps/slides/src/preload/index'),
  () => import('../../apps/slides/src/renderer/main'),
)
