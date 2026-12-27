import { setDocsShellHooks } from '../../apps/docs/src/main/docs-main'
import { materializeLazyDocx } from '../../apps/docs/src/main/lazy-media'
import { ipcMain, post, wrapHandler } from '../runtime/electron-main'
import { handOverTogether, type Outcome } from '../runtime/host'
import { readFileSync } from '../runtime/node/fs'
import { basename } from '../runtime/node/path'
import { unavailable } from '../runtime/unavailable'
import { pathOfDocument } from './docs-passwords'

const withoutFolder = (result: Outcome): Outcome =>
  result.path ? { ...result, path: basename(result.path) } : result

function openTab(path?: string | null): void {
  const document = path
    ? { kind: 'file', name: basename(path), bytes: readFileSync(path) }
    : { kind: 'blank' }
  post({ type: 'event', channel: 'docs:open-in-new-tab', args: [document] })
}

export function openTabsAndHandOverExports(): void {
  setDocsShellHooks({
    openTab,
    listTabs: () => [],
    focusTab: unavailable('focusTab'),
    closeActiveTab: unavailable('closeActiveTab'),
    openGeneratedPath: () => true,
  })
  ipcMain.handle('win:new', (_event, path) => openTab(path as string | null))
  ipcMain.handle('docs:put-pictures-in', async (_event, bytes) => {
    return (await materializeLazyDocx(Buffer.from(bytes as Uint8Array))).bytes
  })
  wrapHandler(
    'docs:export-html',
    (exportHtml) =>
      async (...args) =>
        withoutFolder((await exportHtml(...args)) as Outcome),
  )
  wrapHandler(
    'docs:save-template',
    (saveTemplate) =>
      async (...args) =>
        withoutFolder((await saveTemplate(...args)) as Outcome),
  )
  wrapHandler(
    'docs:export-markdown',
    (exportMarkdown) =>
      async (...args) =>
        withoutFolder(
          await handOverTogether(
            async () => (await exportMarkdown(...args)) as Outcome,
            ({ path }) => basename(path!, '.md'),
          ),
        ),
  )
  wrapHandler(
    'docs:merge-output',
    (writeMerged) =>
      (...args) =>
        handOverTogether(
          async () => (await writeMerged(...args)) as Outcome,
          () => basename(pathOfDocument() ?? 'Documents').replace(/\.docx$/i, ''),
        ),
  )
}
