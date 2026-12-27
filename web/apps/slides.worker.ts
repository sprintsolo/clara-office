import '../runtime/globals'
import {
  createSlidesView,
  requestSlidesClose,
  slidesIsDirty,
} from '../../apps/slides/src/main/slides-main'
import { serve, WORK } from '../runtime/host'
import { askBeforeReplacing } from '../runtime/replace-document'
import { sessions } from '../../apps/slides/src/main/session-state'
import { prepareFonts } from './slides-fonts'
import type { WebContents } from '../runtime/electron-main'
import { leaveOutWrites } from '../runtime/left-out-writes'
import { handOverPicturesAsOneFile } from './slides-export'
import { enableSlidesMedia } from './slides-media'
import { showSlidesMenu } from './slides-menu'
import { openDecks } from './slides-open'
import { enableSlidesPresentation } from './slides-present-worker'
import { shareCopiesWithOtherTabs } from './slides-transfer'

const isOpenDocument = (path: string) => [...sessions.values()].some((each) => each.path === path)
/**
 * GenOffice writes a recovery copy of an edited deck every 30 seconds. The disk is memory that ends with the tab, and a
 * copy that is made while an application stores the deck makes GenOffice take the edits in the copy for saved ones.
 */
leaveOutWrites((path) => !path.startsWith(`${WORK}/`) && !isOpenDocument(path))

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
  isOpenDocumentOutsideWork: (_id, path) => isOpenDocument(path),
  hasUnsavedEdits: slidesIsDirty,
})
