import '../runtime/globals'
import imageCodecUrl from '../engine/dist/image-codec.wasm?url'
import {
  buildDocsMenu,
  configureDocsRuntime,
  createDocsView,
  docsFileRenamed,
  queueDocsResultDoc,
  registerDocsIpc,
  registerProjectIpc,
} from '../../apps/docs/src/main/docs-main'
import { SAVE_AS_EXPORT_FILTERS } from '../../apps/docs/src/shared/save-as-format'
import { commandsThatRead, runAgentCommand, takeAgentCommands } from './docs-agent'
import { showDocsMenu } from './docs-menu'
import { openTabsAndHandOverExports } from './docs-new-tabs'
import { followDocumentOfPage, openOtherFiles } from './docs-open'
import { documentGetsPath, keepPasswordsWithTheirDocument } from './docs-passwords'
import { app, dialog, post, WebContents, wrapHandler } from '../runtime/electron-main'
import { moveFileIfThere, serve, WORK } from '../runtime/host'
import { loadImageCodec } from '../runtime/image-codec'
import { placeFile } from '../runtime/node/fs'

const ensureImageCodec = () => loadImageCodec(imageCodecUrl)

const settings = app.getPath('userData')
/**
 * GenOffice copies every file it opens into this folder and carries on when it cannot. The disk is
 * memory that ends with the tab, so a file in the folder's place keeps the copy from being made.
 */
placeFile(`${settings}/originals`, '')
placeFile(
  `${settings}/app-settings.json`,
  JSON.stringify({ defaultSaveDir: WORK, excludedFolders: [WORK] }),
)

app.getSystemLocale = () => navigator.language

SAVE_AS_EXPORT_FILTERS.splice(
  0,
  SAVE_AS_EXPORT_FILTERS.length,
  ...SAVE_AS_EXPORT_FILTERS.filter(({ extensions }) => !extensions.includes('pdf')),
)

configureDocsRuntime({ preloadPath: '', rendererFile: '' })
registerProjectIpc()
registerDocsIpc()
openOtherFiles()
followDocumentOfPage()
openTabsAndHandOverExports()
takeAgentCommands()
keepPasswordsWithTheirDocument()
for (const channel of ['docs:save-template', 'docs:copy-image-to-clipboard']) {
  wrapHandler(channel, (handler) => async (...args) => {
    await ensureImageCodec()
    return handler(...args)
  })
}
wrapHandler('docs:link-source-claim', () => () => null)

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
  async open(path, untitled) {
    if (path && !/\.docx$/i.test(path))
      throw new Error('the Word page opens only files whose address ends in .docx')
    const { webContents } = createDocsView(path ?? undefined)
    if (untitled) queueDocsResultDoc(webContents.id, { bytes: Buffer.from(untitled) })
    showDocsMenu(webContents)
    return webContents as unknown as WebContents
  },
  drawMenu: buildDocsMenu,
  rename(id, from, to) {
    const path = to(from ?? `${WORK}/untitled.docx`)
    if (from) moveFileIfThere(from, path)
    const view = WebContents.fromId(id) as unknown as Parameters<typeof docsFileRenamed>[0]
    docsFileRenamed(view, from as string, path)
    documentGetsPath(id, path)
    return path
  },
  runAgentCommand,
  commandsThatRead,
  saysThatItTakesCommandsOn: 'docs:mcp-ready',
})
