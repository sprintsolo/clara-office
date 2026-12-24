import { startPage } from '../runtime/page'

void startPage(
  new Worker(new URL('./sheets.worker.ts', import.meta.url), {
    type: 'module',
    name: 'sheets-main',
  }),
  () => import('../../apps/sheets/src/preload/index'),
  () => import('../../apps/sheets/src/renderer/main'),
)
