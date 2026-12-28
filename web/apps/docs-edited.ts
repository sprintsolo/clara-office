import type { DocDirtyState } from '../../apps/docs/src/renderer/doc-dirty'
import { hasUnsavedChanges } from './docs-saved-state'

let latest: DocDirtyState | null = null
export const documentStateIs = (state: DocDirtyState): void => void (latest = state)

/** A text box, a header and a table inside a table put their text into the document when they are left as a whole. */
const BESIDE_THE_DOCUMENT = '.doc-page [contenteditable], .page-hf-editor *'
const holderOf = (element: Element): Element =>
  element.closest('.page-hf-editor, .ProseMirror.doc-page > *') ?? element
let typedIn: Element | null = null

export function noticeTyping(element: unknown): void {
  if (element instanceof Element && element.matches(BESIDE_THE_DOCUMENT))
    typedIn = holderOf(element)
}
window.addEventListener('input', ({ target }) => noticeTyping(target), { capture: true })
window.addEventListener('focusout', ({ relatedTarget }) => {
  if (!typedIn?.contains(relatedTarget as Node | null)) typedIn = null
})
window.addEventListener('ai-docs-commit-tables', () => queueMicrotask(() => (typedIn = null)))

export const isWordDocumentEdited = (): boolean =>
  typedIn !== null || (latest !== null && hasUnsavedChanges(latest))
