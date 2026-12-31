import type { PdfApi } from '../../apps/pdf/src/shared/ipc'

export type LockCheck = Awaited<ReturnType<PdfApi['checkPdfPassword']>>
type Opened = Extract<LockCheck, { ok: true }> & { password: string }

let opened: Opened | null = null
export const openedWith = (password: string, lock: Extract<LockCheck, { ok: true }>): void =>
  void (opened = { ...lock, password })
export const forgetPassword = (): void => void (opened = null)

/** What opened the shown PDF, or null when it is not locked, or was not opened yet. */
export const passwordOfShownPdf = (): string | null => opened && opened.password
export const isOpenedByUser = (): boolean => opened?.unlockedAs === 'user'
export const doesOwnerForbidChanges = (): boolean =>
  isOpenedByUser() && !opened!.permissions.modifying
