import * as original from '../../../apps/slides/src/renderer/file-actions'
import { oneAtATime } from '../one-at-a-time'

export * from '../../../apps/slides/src/renderer/file-actions'

const isDirty = () => window.slidesApi.isDirty()

/**
 * GenOffice puts an AutoSave behind a save that is running, and counts the deck as saved after each. On the desktop a
 * save takes milliseconds. An application can take long, and would get the same file twice or edits would look saved.
 */
export const save: typeof original.save = oneAtATime(async (getCtx, quiet) => {
  if (quiet) {
    await original.afterSaves(async () => {})
    await getCtx().flushNotes()
    if (!(await isDirty())) return true
  }
  const isSaved = await original.save(getCtx, quiet)
  if (isSaved && (await isDirty())) getCtx().setDirty(true)
  return isSaved
})

/** The browser's print dialog asks for the name of the file, and does not say whether one was written. */
export const exportPdf: typeof original.exportPdf = async (ctx, outPath) => {
  if (outPath) return original.exportPdf(ctx, outPath)
  const wasOffered = await original.exportPdf(ctx, `${original.exportBaseName(ctx)}.pdf`)
  if (wasOffered) ctx.setStatus('')
  return wasOffered
}
