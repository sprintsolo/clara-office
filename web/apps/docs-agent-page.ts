import type { Editor } from '@tiptap/react'
import { redactTextBetween, type RedactableNode } from '../../apps/docs/src/renderer/ai/redact-view'
import { goTo, selection } from '../runtime/genoffice-control'
import type { AnswersToAgent } from '../runtime/protocol'
import { undoForAgent } from './docs-agent-undo'
import { USER_IS_TYPING, wouldInterruptTheUser } from './docs-refusals-to-agents'

let currentEditor: () => Editor | null = () => null
export const takeEditorFrom = (get: typeof currentEditor): void => void (currentEditor = get)

function openEditor(): Editor {
  const editor = currentEditor()
  if (!editor) throw new Error('the document is not ready')
  return editor
}

export const answersToAgent: AnswersToAgent = {
  undo: async () => undoForAgent(openEditor()),
  async selection() {
    const editor = openEditor()
    const { from, to } = editor.state.selection
    const text = redactTextBetween(editor.getJSON() as RedactableNode, from, to)
    return { ...(await selection()), text }
  },
  async goTo(input) {
    if (wouldInterruptTheUser(openEditor())) throw new Error(USER_IS_TYPING)
    return goTo(input)
  },
}
