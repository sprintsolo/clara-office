import '../runtime/globals'
import { readFileSync } from 'node:fs'
import {
  createSlidesView,
  installSlidesMenu,
  requestSlidesClose,
  slidesFileRenamed,
  slidesIsDirty,
} from '../../apps/slides/src/main/slides-main'
import { moveFileIfThere, serve, WORK } from '../runtime/host'
import { askBeforeReplacing } from '../runtime/replace-document'
import { sessions } from '../../apps/slides/src/main/session-state'
import { commandsThatRead, runAgentCommand } from './slides-agent'
import { prepareFonts } from './slides-fonts'
import { ipcMain, WebContents } from '../runtime/electron-main'
import { nameOfKeptFile } from '../runtime/kept-names'
import { leaveOutWrites } from '../runtime/left-out-writes'
import { handOverPicturesTogether } from './slides-export'
import { enableSlidesMedia } from './slides-media'
import { keepDeckAsItIsWhileViewing, setViewing } from './slides-viewing'
import { showSlidesMenu } from './slides-menu'
import { openDecks } from './slides-open'
import { enableSlidesPresentation } from './slides-present-worker'
import { shareCopiesWithOtherTabs } from './slides-transfer'

const isOpenDocument = (path: string) => [...sessions.values()].some((each) => each.path === path)
/**
 * GenOffice writes a recovery copy of an edited deck every 30 seconds. The disk is memory that ends with the tab, and a
 * copy that is made while an application stores the deck makes GenOffice take the edits in the copy for saved ones.
 */
leaveOutWrites(
  (path) => !path.startsWith(`${WORK}/`) && !isOpenDocument(path) && !nameOfKeptFile(path),
)

const CARLITO_FILE = /^Carlito-(?:Regular|Bold|Italic|BoldItalic)\.ttf$/
ipcMain.handle('clara:carlito-fonts', (_event, names: string[]) =>
  Object.fromEntries(
    names
      .filter((name) => CARLITO_FILE.test(name))
      .map((name) => {
        const bytes = readFileSync(`/app/assets/${name}`)
        return [name, new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength).slice()]
      }),
  ),
)

const mayReplace = (view: WebContents) =>
  requestSlidesClose(view as unknown as Parameters<typeof requestSlidesClose>[0])

serve({
  async open(path) {
    await prepareFonts()
    const { webContents } = createSlidesView(path)
    openDecks(path, mayReplace)
    askBeforeReplacing('slides:new-from-template', mayReplace, ([, name]) => name !== undefined)
    handOverPicturesTogether()
    showSlidesMenu()
    shareCopiesWithOtherTabs()
    enableSlidesPresentation()
    enableSlidesMedia()
    keepDeckAsItIsWhileViewing()
    return webContents as unknown as WebContents
  },
  isOpenDocumentOutsideWork: (_id, path) => isOpenDocument(path),
  hasUnsavedEdits: slidesIsDirty,
  drawMenu: installSlidesMenu,
  rename(id, _from, to) {
    const from = sessions.get(id)!.path
    const path = to(from || `${WORK}/untitled.pptx`)
    if (from) moveFileIfThere(from, path)
    const view = WebContents.fromId(id) as unknown as Parameters<typeof slidesFileRenamed>[0]
    slidesFileRenamed(view, from as string, path)
    return path
  },
  setViewing,
  runAgentCommand,
  commandsThatRead,
})
