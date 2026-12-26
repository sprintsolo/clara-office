import '../runtime/globals'
import {
  configureDocsRuntime,
  createDocsView,
  registerDocsIpc,
  registerProjectIpc,
} from '../../apps/docs/src/main/docs-main'
import { OPENABLE_DOC_EXTENSIONS } from '../../apps/docs/src/shared/open-file'
import { SAVE_AS_EXPORT_FILTERS } from '../../apps/docs/src/shared/save-as-format'
import { showDocsMenu } from './docs-menu'
import { app, dialog, post, wrapHandler, type WebContents } from '../runtime/electron-main'
import { serve, WORK } from '../runtime/host'
import { placeFile } from '../runtime/node/fs'

const settings = app.getPath('userData')
/**
 * GenOffice copies every file it opens into this folder and carries on when it cannot. The disk is
 * memory that ends with the tab, so a file in the folder's place keeps the copy from being made.
 */
placeFile(`${settings}/originals`, '')
placeFile(`${settings}/app-settings.json`, JSON.stringify({ defaultSaveDir: WORK }))

app.getSystemLocale = () => navigator.language

SAVE_AS_EXPORT_FILTERS.splice(
  0,
  SAVE_AS_EXPORT_FILTERS.length,
  ...SAVE_AS_EXPORT_FILTERS.filter(({ extensions }) => !extensions.includes('pdf')),
)

const openable = OPENABLE_DOC_EXTENSIONS as unknown as string[]
openable.splice(0, openable.length, ...openable.filter((extension) => !/^hwpx?$/.test(extension)))

configureDocsRuntime({ preloadPath: '', rendererFile: '' })
registerProjectIpc()
registerDocsIpc()

wrapHandler('docs:spell-add-word', (add) => async (...args) => {
  const ok = await add(...args)
  const word = typeof args[1] === 'string' ? args[1].trim() : ''
  if (ok && word) post({ type: 'spell-word', word, known: true, persist: true })
  return ok
})

/** GenOffice drops the error. A cancelled dialog has none. */
wrapHandler('docs:save-image-as', (save) => async (...args) => {
  const result = (await save(...args)) as { ok: boolean; error?: string }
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
    if (path && !/\.docx$/i.test(path))
      throw new Error('the Word page opens only files whose address ends in .docx')
    const { webContents } = createDocsView(path ?? undefined)
    showDocsMenu(webContents)
    return webContents as unknown as WebContents
  },
})
