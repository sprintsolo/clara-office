import '../runtime/globals'
import { createSlidesView } from '../../apps/slides/src/main/slides-main'
import { serve } from '../runtime/host'
import type { WebContents } from '../runtime/electron-main'

serve((path) => createSlidesView(path).webContents as unknown as WebContents)
