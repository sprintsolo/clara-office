import type { PdfPermissions } from '../../apps/pdf/src/shared/ipc'
import { isKeptWhole } from './password-length'

const NOT_SHOWN = /[\p{C}\p{Zl}\p{Zp}]|\p{Default_Ignorable_Code_Point}/u

/** A program that opens the file takes the letters in their usual form (ISO 32000-2, 7.6.4.3.3). */
const PASSWORD_PROBLEMS = {
  empty: (password: string) => !password,
  notShown: (password: string) => NOT_SHOWN.test(password),
  inParts: (password: string) => password !== password.normalize('NFC'),
  notUsual: (password: string) => password !== password.normalize('NFKC'),
  tooLong: (password: string) => !isKeptWhole(password),
}
type PasswordProblem = keyof typeof PASSWORD_PROBLEMS
export type ProtectionProblem =
  { kind: PasswordProblem; password: 'userPassword' | 'ownerPassword' } | { kind: 'limitsNobody' }

type Protection = { userPassword: string; ownerPassword: string; permissions: PdfPermissions }

export function problemWithProtection(protection: Protection): ProtectionProblem | undefined {
  for (const password of ['userPassword', 'ownerPassword'] as const)
    for (const [kind, isThere] of Object.entries(PASSWORD_PROBLEMS))
      if (isThere(protection[password])) return { kind: kind as PasswordProblem, password }
  const { userPassword, ownerPassword, permissions } = protection
  if (ownerPassword === userPassword && Object.values(permissions).includes(false))
    return { kind: 'limitsNobody' }
}
