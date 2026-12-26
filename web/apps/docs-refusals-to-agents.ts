import type { Editor } from '@tiptap/react'

export const NO_PICTURE_FROM_ANOTHER_SITE =
  'the page loads no picture from another site; pass the picture itself as a data:image/ address'

export const PICTURE_NOT_READ =
  'the picture could not be read; pass a png, jpg or gif picture as a base64 data:image/ address'

export const NOT_READ_YET =
  'read the document with read_document or read_blocks before rewriting it'

export const HIDDEN_TEXT_WOULD_BE_COPIED =
  'the user hides some text of this document from you, and a table of contents, a field or a bookmark could show it. ' +
  'Ask the user to insert it.'

export const HIDDEN_TEXT_WOULD_BE_LOST =
  'one of these blocks holds text that the user hides from you, shown as {{...}}, and replacing the block would delete it. ' +
  'Change the text around it with findReplace, or insert a new block.'

export const USER_IS_TYPING =
  'the user is typing in a text box, a header or footer, a new comment or a table inside a table, or is composing a character, ' +
  'and this command could lose what they type. Read the document again and retry in a moment.'

const OPEN_FIELDS = '.doc-content-editing, .page-hf-editor'

export function wouldInterruptTheUser({ view }: Editor): boolean {
  const field = document.activeElement
  const besideTheText =
    field instanceof HTMLElement && field.isContentEditable && field !== view.dom
  return view.composing || besideTheText || document.querySelector(OPEN_FIELDS) !== null
}

export const wouldLoseTypedText = (editor: Editor): boolean =>
  wouldInterruptTheUser(editor) || document.querySelector('.comment-compose') !== null
