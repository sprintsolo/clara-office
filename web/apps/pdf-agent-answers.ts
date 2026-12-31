export const NOT_CHANGEABLE =
  'the PDF cannot be changed: it is open for viewing only, or its password does not allow changes'

export const TOLD_FOR_A_DESKTOP: readonly (readonly [RegExp, string])[] = [
  [
    /The file was saved, rewritten on disk \(cannot be undone\) and reloaded; it/,
    'Earlier changes are part of the document now and cannot be undone; undo_pdf takes back this one. The document',
  ],
  [
    /the pending edits had already been saved to the file first: .* the undo history is cleared/,
    'the earlier changes became part of the document first, which is not saved yet: undo_pdf no longer reaches them, and page numbers follow the present order',
  ],
  [/saved at \S.* and opened in a new tab/, 'given to the user as a new file'],
  [/ into \/\S*\. The current/, ', which the user receives. The current'],
  [/The current document was saved and (keeps|is)/, 'The current document $1'],
  [
    /The document is encrypted and read-only; it cannot be modified\.( Inform the user\.)?/,
    NOT_CHANGEABLE,
  ],
]
