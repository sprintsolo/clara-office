import '../runtime/globals'
import {
  configureDocsRuntime,
  createDocsView,
  registerDocsIpc,
  registerProjectIpc,
} from '../../apps/docs/src/main/docs-main'
import {
  afterHandler,
  app,
  clipboard,
  copyHtml,
  dialog,
  type WebContents,
} from '../runtime/electron-main'
import { serve, WORK } from '../runtime/host'
import { placeFile } from '../runtime/node/fs'

const settings = app.getPath('userData')
/**
 * GenOffice copies every file it opens into this folder and carries on when it cannot. The disk is
 * memory that ends with the tab, so a file in the folder's place keeps the copy from being made.
 */
placeFile(`${settings}/originals`, '')
/** A file GenOffice cannot read leaves a blank document, which it saves in this folder unasked. */
placeFile(`${settings}/app-settings.json`, JSON.stringify({ defaultSaveDir: WORK }))

configureDocsRuntime({ preloadPath: '', rendererFile: '' })
registerProjectIpc()
registerDocsIpc()

/** GenOffice cuts the picture once this answers yes. */
afterHandler<boolean>(
  'docs:copy-image-to-clipboard',
  (written) => written && copyHtml(clipboard.readHTML()),
)
/** GenOffice drops the error. A cancelled dialog has none. */
afterHandler<{ ok: boolean; error?: string }>('docs:save-image-as', (result) => {
  if (result.error)
    dialog.showErrorBox(
      app.language.startsWith('ko')
        ? '그림을 저장하지 못했습니다'
        : 'The picture could not be saved',
      result.error,
    )
  return result
})
serve({
  async open(path) {
    if (!path || !/\.docx$/i.test(path))
      throw new Error('the Word page needs ?file= with an address that ends in .docx')
    return createDocsView(path).webContents as unknown as WebContents
  },
})
