import type { Editor } from '@tiptap/react'
import { asStepOfAgent } from '../../apps/docs-agent-undo'
import * as original from '../../../apps/docs/src/renderer/editor/ai-scope-guard'

export * from '../../../apps/docs/src/renderer/editor/ai-scope-guard'

function withoutMovingTheCaret<T>(editor: Editor, write: () => T): T {
  let result!: T
  const written = editor.captureTransaction(() => {
    result = write()
  })
  if (written)
    editor.view.dispatch(
      written.setSelection(editor.state.selection.map(written.doc, written.mapping)),
    )
  return result
}

export const withAiScopeEnforced: typeof original.withAiScopeEnforced = (editor, write) =>
  original.withAiScopeEnforced(editor, () =>
    asStepOfAgent(editor, () => withoutMovingTheCaret(editor, write)),
  )
