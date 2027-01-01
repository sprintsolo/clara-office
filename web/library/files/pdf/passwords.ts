import type { PdfProtection } from '../../../../apps/pdf/src/main/pdf-crypt'
import { problemWithProtection, type ProtectionProblem } from '../../../pdf/protection-problem'

const REASONS: Readonly<Record<ProtectionProblem['kind'], string>> = {
  empty: 'is empty, and an empty password locks nobody out.',
  notShown:
    'has a letter that is not seen, such as a line end or a joiner, and nobody could type it.',
  inParts:
    'has letters that are written in parts, such as a Korean syllable or an accent of its own (NFD). Normalize it to NFC.',
  notUsual:
    'has a letter that programs replace with its usual form, such as a letter of full width, a ligature or a wide space (NFKC). Write the usual one.',
  tooLong: 'is longer than the 127 bytes in UTF-8 that a PDF counts. A Korean letter takes 3.',
  limitsNobody:
    'limit those who do not know the password of the owner. Pass an "ownerPassword" that is not the "userPassword".',
}

export function whyNotLockedWith(protection: Required<PdfProtection>): string | undefined {
  const problem = problemWithProtection(protection)
  if (!problem) return
  const field = problem.kind === 'limitsNobody' ? 'permissions' : problem.password
  return `"${field}" ${REASONS[problem.kind]}`
}
