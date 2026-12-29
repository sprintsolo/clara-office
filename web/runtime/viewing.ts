import './viewing.css'

let viewing = false
export const isViewing = (): boolean => viewing

const root = document.documentElement
const DIALOGS = '.modal-backdrop, .dialog-backdrop, [role="dialog"]:not(dialog)'

export function lockDocument(): void {
  viewing = true
  root.dataset.viewing = ''
  for (const dialog of document.querySelectorAll<HTMLElement>(DIALOGS))
    dialog.dataset.suspended = ''
}

export function unlockDocument(): void {
  viewing = false
  delete root.dataset.viewing
  for (const dialog of document.querySelectorAll<HTMLElement>('[data-suspended]'))
    delete dialog.dataset.suspended
}

/** GenOffice reads some shortcuts by the place of the key, and a layout such as the Russian one has no Latin letters. */
export function isOneOfKeys(keys: readonly string[], event: KeyboardEvent): boolean {
  const typed = event.key.toLowerCase()
  const place = /^Key([A-Z])$/.exec(event.code)?.[1]!.toLowerCase() ?? typed
  if (!/^[a-z]$/.test(typed)) return keys.includes(place)
  return keys.includes(typed) && (!event.shiftKey || keys.includes(place))
}
