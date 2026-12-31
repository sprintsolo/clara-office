import { Extension } from '@tiptap/core'
import type { Block } from '@genoffice/docx-engine'
import { HOLDS_ONE_PARAGRAPH } from './control-ends'

/**
 * Modified by clara-office: a new file.
 *
 * What Enter does in a control that may have only one paragraph. Word puts a line break into
 * plain text that may have several lines.
 */
export function enterInControl(block: Block): 'line' | 'nothing' | null {
  const { openXml = '' } = block.sdtShells?.at(-1) ?? block.sdtShell ?? {}
  if (!HOLDS_ONE_PARAGRAPH.test(openXml)) return null
  return /<w:text\b[^>]*w:multiLine="(?:1|true|on)"/.test(openXml) ? 'line' : 'nothing'
}

const BEFORE_OTHER_ENTER_HANDLERS = 1100

export const OneParagraphControlExtension = Extension.create({
  name: 'oneParagraphControl',
  priority: BEFORE_OTHER_ENTER_HANDLERS,
  addKeyboardShortcuts() {
    return {
      Enter: () => {
        const { $from, $to } = this.editor.state.selection
        const enter = $from.parent.attrs.enterInControl
        if (!enter || !$from.sameParent($to)) return false
        return enter === 'nothing' || this.editor.commands.insertContent({ type: 'hardBreak' })
      },
    }
  },
})
