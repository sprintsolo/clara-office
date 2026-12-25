import '../runtime/globals'
import {
  createSlidesView,
  requestSlidesClose,
  slidesIsDirty,
} from '../../apps/slides/src/main/slides-main'
import { serve } from '../runtime/host'
import { askBeforeReplacing } from '../runtime/replace-document'
import { prepareFonts } from './slides-fonts'
import type { WebContents } from '../runtime/electron-main'
import { handOverPicturesAsOneFile } from './slides-export'
import { showSlidesMenu } from './slides-menu'

const mayReplace = (view: WebContents) =>
  requestSlidesClose(view as unknown as Parameters<typeof requestSlidesClose>[0])

serve({
  async open(path) {
    await prepareFonts()
    const { webContents } = createSlidesView(path)
    askBeforeReplacing('slides:open', mayReplace)
    askBeforeReplacing('slides:open-path', mayReplace, () => true)
    askBeforeReplacing('slides:new-from-template', mayReplace, ([, name]) => name !== undefined)
    handOverPicturesAsOneFile()
    showSlidesMenu()
    return webContents as unknown as WebContents
  },
  hasUnsavedEdits: slidesIsDirty,
})
