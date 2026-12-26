import { USER_IS_TYPING, wouldInterruptTheUser } from '../../apps/docs-refusals-to-agents'
import { isDocDirty } from '../../../apps/docs/src/renderer/doc-dirty'
import * as original from '../../../apps/docs/src/renderer/file-actions'

export * from '../../../apps/docs/src/renderer/file-actions'

/**
 * The copy would stay on a disk that ends with the tab. For a document that was never saved,
 * GenOffice saves it as a file instead, so the user would get a download nobody asked for.
 */
export const writeRecoveryCopy = async (): Promise<void> => {}

/** A save for an agent leaves the document unsaved, which is wrong when nobody changed it. */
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

/** GenOffice ends a save by giving the open document the name of the saved file. */
export const loadFile: typeof original.loadFile = async (ctx, result) => {
  await saving
  return original.loadFile(ctx, result)
}

/** A page cannot write a PDF file, but the browser's print dialog can. */
export const exportPdf: typeof original.exportPdf = async (ctx, outPath, closingPreview) => {
  if (outPath) return original.exportPdf(ctx, outPath, closingPreview)
  original.printDoc(ctx)
  return false
}
