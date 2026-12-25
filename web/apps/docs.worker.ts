import '../runtime/globals'
import {
  configureDocsRuntime,
  createDocsView,
  registerDocsIpc,
  registerProjectIpc,
} from '../../apps/docs/src/main/docs-main'
import { app, type WebContents } from '../runtime/electron-main'
import { serve, WORK } from '../runtime/host'
import { placeFile } from '../runtime/node/fs'

const settings = app.getPath('userData')
/**
 * GenOffice copies every file it opens into this folder and carries on when it cannot. The disk is
 * memory that ends with the tab, so a file in the folder's place keeps the copy from being made.
 */
placeFile(`${settings}/originals`, '')
/** GenOffice saves a new document in this folder without asking for a name. */
placeFile(`${settings}/app-settings.json`, JSON.stringify({ defaultSaveDir: WORK }))

/** The paper of a new document follows the computer, not the language of the interface. */
app.getSystemLocale = () => navigator.language

configureDocsRuntime({ preloadPath: '', rendererFile: '' })
registerProjectIpc()
registerDocsIpc()
serve({
  async open(path) {
    if (path && !/\.docx$/i.test(path))
      throw new Error('the Word page opens only files whose address ends in .docx')
    return createDocsView(path ?? undefined).webContents as unknown as WebContents
  },
})
