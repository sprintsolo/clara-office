import '../runtime/globals'
import { createSlidesView, slidesIsDirty } from '../../apps/slides/src/main/slides-main'
import { serve } from '../runtime/host'
import type { WebContents } from '../runtime/electron-main'

serve({
  open: async (path) => createSlidesView(path).webContents as unknown as WebContents,
  hasUnsavedEdits: slidesIsDirty,
})
