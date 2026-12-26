import { USER_IS_TYPING, wouldInterruptTheUser } from '../../apps/docs-refusals-to-agents'
import { isDocDirty } from '../../../apps/docs/src/renderer/doc-dirty'
import { ipcRenderer } from '../electron-renderer'
import * as original from '../../../apps/docs/src/renderer/file-actions'

export * from '../../../apps/docs/src/renderer/file-actions'

/**
 * The copy would stay on a disk that ends with the tab. For a document that was never saved,
 * GenOffice saves it as a file instead, so the user would get a download nobody asked for.
 */
export const writeRecoveryCopy = async (): Promise<void> => {}

async function saveUnchangedDocument(args: Parameters<typeof original.save>): Promise<boolean> {
  const [{ editor, dirtyRef, saveIncompleteRef }] = args
  const before = editor?.state.doc
  const saved = await original.save(...args)
  if (saved && editor?.state.doc === before) {
    dirtyRef.current = false
    saveIncompleteRef.current = false
  }
  return saved
}

let saving: Promise<unknown> = Promise.resolve()
export const save: typeof original.save = (...args) => {
  const [ctx, , , , agentTarget] = args
  if (agentTarget && ctx.editor && wouldInterruptTheUser(ctx.editor)) {
    agentTarget.onError?.(USER_IS_TYPING)
    return Promise.resolve(false)
  }
  const saved =
    agentTarget && !isDocDirty(ctx) ? saveUnchangedDocument(args) : original.save(...args)
  saving = Promise.allSettled([saving, saved])
  return saved
}

ipcRenderer.prepareBeforeSending('docs:set-password', () => saving)

type Context = Parameters<typeof original.newFile>[0]
const tellingOfReplacement = (ctx: Context): Context => ({
  ...ctx,
  setDoc(next) {
    if (typeof next !== 'function')
      void ipcRenderer.invoke('docs:document-replaced', next?.filePath ?? null)
    ctx.setDoc(next)
  },
})

/** GenOffice ends a save by giving the open document the name of the saved file. */
export const loadFile: typeof original.loadFile = async (ctx, result) => {
  await saving
  return original.loadFile(tellingOfReplacement(ctx), result)
}
export const newFile: typeof original.newFile = async (ctx) => {
  await saving
  return original.newFile(tellingOfReplacement(ctx))
}

/** A page cannot write a PDF file, but the browser's print dialog can. */
export const exportPdf: typeof original.exportPdf = async (ctx, outPath, closingPreview) => {
  if (outPath) return original.exportPdf(ctx, outPath, closingPreview)
  original.printDoc(ctx)
  return false
}
