import { isDocDirty, type DocDirtyState } from '../../apps/docs/src/renderer/doc-dirty'

let latest: DocDirtyState | null = null
export const documentStateIs = (state: DocDirtyState): void => void (latest = state)

/** A text box, a header and a table inside a table put their text into the document when they are left. */
let typedBesideTheDocument: Element | null = null
window.addEventListener(
  'input',
  ({ target }) => {
    if (
      target instanceof Element &&
      target.matches('.doc-page [contenteditable], .page-hf-editor *')
    )
      typedBesideTheDocument = target
  },
  { capture: true },
)
window.addEventListener('focusout', ({ target }) => {
  if (target === typedBesideTheDocument) typedBesideTheDocument = null
})

export const isWordDocumentEdited = (): boolean =>
  typedBesideTheDocument !== null || (latest !== null && isDocDirty(latest))
