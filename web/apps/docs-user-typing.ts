import type { Editor } from '@tiptap/react'

export const USER_IS_TYPING =
  'the user is typing in a text box, a header or footer, or a table inside a table, or is composing a character, ' +
  'and this command could lose what they type. Read the document again and retry in a moment.'

export function wouldInterruptTheUser({ view }: Editor): boolean {
  const field = document.activeElement
  const besideTheText =
    field instanceof HTMLElement && field.isContentEditable && field !== view.dom
  return document.hasFocus() && (view.composing || besideTheText)
}
