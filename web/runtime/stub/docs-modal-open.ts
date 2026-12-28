import type { MenuCommand } from '../../../apps/docs/src/shared/ipc'

export const ENTER_VIEWING = '\0clara-enter'
export const LEAVE_VIEWING = '\0clara-leave'

const UNDER_A_DIALOG: readonly MenuCommand[] = ['save', 'save-as']

export const isModalOpen = (): boolean =>
  [...document.querySelectorAll('.modal-backdrop, [aria-modal="true"]')].some(
    (el) => !el.closest('[data-suspended]'),
  )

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
