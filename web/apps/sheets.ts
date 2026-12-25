import { startPage } from '../runtime/page'

void startPage({
  worker: new Worker(new URL('./sheets.worker.ts', import.meta.url), {
    type: 'module',
    name: 'sheets-main',
  }),
  preload: () => import('../../apps/sheets/src/preload/index'),
  renderer: () => import('../../apps/sheets/src/renderer/main'),
  unsavedEdits: 'reported by the worker',
})
