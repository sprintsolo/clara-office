const TEXTS = [
  '.pdf-note-draft-box textarea',
  '.pdf-note-edit-box textarea',
  '.pdf-note-reply-box textarea',
  '.pdf-textedit-input',
].join()

const typed = new Set<HTMLTextAreaElement | HTMLInputElement>()
window.addEventListener(
  'input',
  ({ target }) => {
    if (target instanceof Element && target.matches(TEXTS)) typed.add(target as HTMLTextAreaElement)
  },
  { capture: true },
)

/** GenOffice counts a comment or a line of text as an edit only after it left its box. */
export function isTextUnfinished(): boolean {
  for (const box of typed) if (!box.isConnected) typed.delete(box)
  return [...typed].some((box) => box.value !== '')
}
