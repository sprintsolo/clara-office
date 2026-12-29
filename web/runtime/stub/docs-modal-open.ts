import type { MenuCommand } from '../../../apps/docs/src/shared/ipc'

export const ENTER_VIEWING = '\0clara-enter'
export const LEAVE_VIEWING = '\0clara-leave'

const UNDER_A_DIALOG: readonly MenuCommand[] = ['save', 'save-as']

export const isModalOpen = (): boolean => {
  const root = document.body
  if (!root) return false
  const stack: Element[] = [root]
  while (stack.length > 0) {
    const el = stack.pop()!
    if (
      el.hasAttribute('data-suspended') ||
      el.classList.contains('ProseMirror') ||
      el.classList.contains('page-wrap')
    ) {
      continue
    }
    if (el.classList.contains('modal-backdrop') || el.getAttribute('aria-modal') === 'true') {
      return true
    }
    for (let child = el.firstElementChild; child; child = child.nextElementSibling) {
      stack.push(child)
    }
  }
  return false
}

export function menuCommandRunner(
  run: (command: MenuCommand, payload?: string) => void,
  refused: () => void,
): (command: MenuCommand, payload?: string) => void {
  return (command, payload) => {
    if (command === 'read-mode' && (payload === ENTER_VIEWING || payload === LEAVE_VIEWING))
      run(command, payload)
    else if (isModalOpen() && !UNDER_A_DIALOG.includes(command)) refused()
    else run(command, payload)
  }
}
