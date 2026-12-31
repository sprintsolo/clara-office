import { hasOpenEdit } from '../../../apps/slides/src/renderer/active-edit'
import * as original from '../../../apps/slides/src/renderer/file-actions'
import { IS_EDITED } from '../../apps/slides-page-channels'
import { isTextUnfinished } from '../../apps/slides-typing'
import { isAutoSaveOn } from '../auto-save'
import { ipcRenderer } from '../electron-renderer'

export * from '../../../apps/slides/src/renderer/file-actions'

type ActionContext = Parameters<typeof original.exportPdf>[0]
type GetContext = Parameters<typeof original.save>[0]

declare global {
  interface Window {
    claraPictures?: ActionContext['images']
  }
}

/**
 * A finished save hands the slides back, and GenOffice draws them anew. That fills an open text box with the stored
 * text again. The save keeps the ids of the elements, so the slides on the screen stay valid without it.
 */
const keepingOpenEdit =
  (getCtx: GetContext): GetContext =>
  () => {
    const ctx = getCtx()
    const unlessEditing =
      <A extends unknown[]>(set: (...args: A) => void) =>
      (...args: A): void => {
        if (!hasOpenEdit(getCtx())) set(...args)
      }
    return {
      ...ctx,
      setSelectedIds: unlessEditing(ctx.setSelectedIds),
      setEnteredGroupId: unlessEditing(ctx.setEnteredGroupId),
      setEditing: unlessEditing(ctx.setEditing),
      setEditingCell: unlessEditing(ctx.setEditingCell),
      setSlides: unlessEditing(ctx.setSlides),
    }
  }

const isEdited = async () => isTextUnfinished() || (await ipcRenderer.invoke(IS_EDITED)) === true

let running = 0
async function saving<T>(
  getCtx: GetContext,
  write: (getCtx: GetContext) => Promise<T>,
): Promise<T> {
  running++
  try {
    const result = await write(keepingOpenEdit(getCtx))
    if (await window.slidesApi.isDirty()) getCtx().setDirty(true)
    return result
  } finally {
    running--
  }
}

/**
 * GenOffice puts an AutoSave behind a save that is running, and counts the deck as saved after each. On the desktop a
 * save takes milliseconds. An application can take long. The AutoSave would then store the same deck twice and end the
 * typing in a text box that was opened meanwhile. It also starts one that the application switched off while it asked
 * for edits.
 */
export const save: typeof original.save = async (getCtx, quiet) => {
  if (quiet && !(await isEdited())) return false
  if (quiet && (running > 0 || !isAutoSaveOn())) return false
  return saving(getCtx, (ctx) => original.save(ctx, quiet))
}
export const saveAs: typeof original.saveAs = (getCtx) => saving(getCtx, original.saveAs)

/** The browser's print dialog asks for the name of the file, and does not say whether one was written. */
export const exportPdf: typeof original.exportPdf = async (ctx, outPath) => {
  if (outPath) {
    window.claraPictures = ctx.images
    return original.exportPdf(ctx, outPath)
  }
  const wasOffered = await original.exportPdf(ctx, `${original.exportBaseName(ctx)}.pdf`)
  if (wasOffered) ctx.setStatus('')
  return wasOffered
}
