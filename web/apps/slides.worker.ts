import '../runtime/globals'
import imageCodecUrl from '../engine/dist/image-codec.wasm?url'
import {
  createSlidesView,
  requestSlidesClose,
  slidesIsDirty,
} from '../../apps/slides/src/main/slides-main'
import { serve } from '../runtime/host'
import { loadImageCodec } from '../runtime/image-codec'
import { askBeforeReplacing } from '../runtime/replace-document'
import { prepareFonts } from './slides-fonts'
import type { WebContents } from '../runtime/electron-main'
import { handOverPicturesAsOneFile } from './slides-export'
import { enableSlidesMedia } from './slides-media'
import { showSlidesMenu } from './slides-menu'
import { openDecks } from './slides-open'
import { enableSlidesPresentation } from './slides-present-worker'
import { shareCopiesWithOtherTabs } from './slides-transfer'

await loadImageCodec(imageCodecUrl)

const mayReplace = (view: WebContents) =>
  requestSlidesClose(view as unknown as Parameters<typeof requestSlidesClose>[0])

serve({
  async open(path) {
    await prepareFonts()
    const { webContents } = createSlidesView(path)
    openDecks(path, mayReplace)
    askBeforeReplacing('slides:new-from-template', mayReplace, ([, name]) => name !== undefined)
    handOverPicturesAsOneFile()
    showSlidesMenu()
    shareCopiesWithOtherTabs()
    enableSlidesPresentation()
    enableSlidesMedia()
    return webContents as unknown as WebContents
  },
  hasUnsavedEdits: slidesIsDirty,
})
