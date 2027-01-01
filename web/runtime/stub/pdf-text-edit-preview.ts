import * as original from '../../../apps/pdf/src/renderer/text-edit-preview'
import { isAsSaved } from '../../apps/pdf-new-text'
import { isShownAsSaved } from '../../apps/pdf-shown-as-saved'

export * from '../../../apps/pdf/src/renderer/text-edit-preview'

export const textEraseKey: typeof original.textEraseKey = (probe) =>
  isAsSaved(probe) ? JSON.stringify(probe) : original.textEraseKey(probe)

export const textEditPreviewParts: typeof original.textEditPreviewParts = (edit, ...view) => {
  const parts = original.textEditPreviewParts(edit, ...view)
  if (!isShownAsSaved(edit)) return parts
  const style = { ...parts.style, color: 'transparent', background: 'transparent' }
  return { style, coverStyle: null }
}

export const textEditPreviewContent: typeof original.textEditPreviewContent = (edit, scale) =>
  isShownAsSaved(edit) ? edit.input.newText : original.textEditPreviewContent(edit, scale)
