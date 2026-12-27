import { closeHistory, undoNoScroll } from '@tiptap/pm/history'
import type { EditorState, Selection, Transaction } from '@tiptap/pm/state'
import type { Editor } from '@tiptap/react'
import {
  NOTHING_OF_YOURS,
  USER_EDITED_SINCE,
  USER_IS_TYPING,
  wouldLoseTypedText,
} from './docs-refusals-to-agents'

/** ProseMirror keeps the selection from before a step with the first change of the step, and with no other. */
type StartOfStep = ReturnType<Selection['getBookmark']>
interface History {
  done: { items: { length: number; get(index: number): { selection?: StartOfStep } } }
}

function* undoableSteps(state: EditorState): Generator<StartOfStep> {
  const history = state.plugins.find((each) =>
    (each as unknown as { key: string }).key.startsWith('history$'),
  )
  const { items } = (history!.getState(state) as History).done
  for (let index = items.length - 1; index >= 0; index--) {
    const { selection } = items.get(index)
    if (selection) yield selection
  }
}

const stepsOfAgent = new WeakSet<StartOfStep>()
const latestStep = ({ state }: Editor) => undoableSteps(state).next().value ?? undefined
const endStep = ({ state, view }: Editor) => view.dispatch(closeHistory(state.tr))
function remember(editor: Editor, before: StartOfStep | undefined): void {
  const after = latestStep(editor)
  if (after && after !== before) stepsOfAgent.add(after)
  endStep(editor)
}

/** Nothing that the user types before or after may join the step. */
export function asStepOfAgent<T>(editor: Editor, write: () => T): T {
  endStep(editor)
  const before = latestStep(editor)
  const result = write()
  remember(editor, before)
  return result
}

const isEdit = (transaction: Transaction) =>
  transaction.docChanged &&
  transaction.getMeta('addToHistory') !== false &&
  !transaction.getMeta('appendedTransaction')

/** For a write that waits first. When the user types meanwhile, the change counts as shared. */
export async function asLaterStepOfAgent<T>(editor: Editor, write: () => Promise<T>): Promise<T> {
  endStep(editor)
  const before = latestStep(editor)
  let edits = 0
  const count = ({ transaction }: { transaction: Transaction }) =>
    void (isEdit(transaction) && edits++)
  editor.on('transaction', count)
  try {
    const result = await write()
    if (edits === 1) remember(editor, before)
    return result
  } finally {
    editor.off('transaction', count)
  }
}

export function undoForAgent(editor: Editor): { undone: true } {
  if (wouldLoseTypedText(editor)) throw new Error(USER_IS_TYPING)
  const [latest, ...earlier] = undoableSteps(editor.state)
  if (!latest || !stepsOfAgent.has(latest))
    throw new Error(
      earlier.some((step) => stepsOfAgent.has(step)) ? USER_EDITED_SINCE : NOTHING_OF_YOURS,
    )
  undoNoScroll(editor.state, (undo) => {
    const caret = editor.state.selection.map(undo.doc, undo.mapping)
    editor.view.dispatch(undo.setSelection(caret))
  })
  return { undone: true }
}
