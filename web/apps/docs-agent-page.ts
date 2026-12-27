import type { Editor } from '@tiptap/react'
import { redactTextBetween, type RedactableNode } from '../../apps/docs/src/renderer/ai/redact-view'
import { goTo, selection } from '../runtime/genoffice-control'
import { undoForAgent } from './docs-agent-undo'
import { USER_IS_TYPING, wouldInterruptTheUser } from './docs-refusals-to-agents'

let currentEditor: () => Editor | null = () => null
export const useEditorOf = (get: typeof currentEditor): void => void (currentEditor = get)

export async function answerAgent(command: string, input: unknown): Promise<unknown> {
  const editor = currentEditor()
  if (!editor) throw new Error('the document is not ready')
  if (command === 'undo') return undoForAgent(editor)
  if (command === 'goTo') {
    if (wouldInterruptTheUser(editor)) throw new Error(USER_IS_TYPING)
    return goTo(input)
  }
  const { from, to } = editor.state.selection
  const text = redactTextBetween(editor.getJSON() as RedactableNode, from, to)
  return { ...(await selection()), text }
}
