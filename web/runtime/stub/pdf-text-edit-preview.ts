import * as original from '../../../apps/pdf/src/renderer/text-edit-preview'
import { isFromAgent } from '../../apps/pdf-agent-text'

export * from '../../../apps/pdf/src/renderer/text-edit-preview'

export const textEraseKey: typeof original.textEraseKey = (probe) =>
  isFromAgent(probe) ? JSON.stringify(probe) : original.textEraseKey(probe)

export const textEditPreviewParts: typeof original.textEditPreviewParts = (edit, ...view) => {
  const parts = original.textEditPreviewParts(edit, ...view)
  if (!isFromAgent(edit.input)) return parts
  const style = { ...parts.style, color: 'transparent', background: 'transparent' }
  return { style, coverStyle: null }
}

export const textEditPreviewContent: typeof original.textEditPreviewContent = (edit, scale) =>
  isFromAgent(edit.input) ? edit.input.newText : original.textEditPreviewContent(edit, scale)
