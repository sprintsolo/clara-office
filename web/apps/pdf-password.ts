import type { PdfApi } from '../../apps/pdf/src/shared/ipc'

export type LockCheck = Awaited<ReturnType<PdfApi['checkPdfPassword']>>
type Opened = Extract<LockCheck, { ok: true }> & { password: string }

let lock: Opened | 'closed' | null = null
let tellOfChange = (): void => {}
export const onLockChange = (listener: () => void): void => void (tellOfChange = listener)

function change(next: typeof lock): void {
  lock = next
  tellOfChange()
}
export const checkedLock = (password: string, check: LockCheck): void =>
  change(check.ok ? { ...check, password } : 'closed')
export const forgetLock = (): void => change(null)

const opened = (): Opened | null => (lock === 'closed' ? null : lock)
export const passwordOfShownPdf = (): string | null => opened()?.password ?? null
export const isOpenedByUser = (): boolean => opened()?.unlockedAs === 'user'
export const isClosedToPrinting = (): boolean =>
  lock === 'closed' || (isOpenedByUser() && !opened()!.permissions.printing)
export const isClosedToChanges = (): boolean =>
  lock === 'closed' || (isOpenedByUser() && !opened()!.permissions.modifying)
