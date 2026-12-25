import '../runtime/globals'
import { createSlidesView, slidesIsDirty } from '../../apps/slides/src/main/slides-main'
import { serve } from '../runtime/host'
import { prepareFonts } from './slides-fonts'
import type { WebContents } from '../runtime/electron-main'

serve({
  async open(path) {
    await prepareFonts()
    return createSlidesView(path).webContents as unknown as WebContents
  },
  hasUnsavedEdits: slidesIsDirty,
})
