import { isKeptWhole } from '../../../pdf/password-length'

const NOT_SHOWN = /\p{C}/u

/**
 * A lock takes the letters as they are given, and a program that opens the file takes them in their usual form
 * (ISO 32000-2, 7.6.4.3.3). Never names the password: an answer can end in a log.
 */
export function problemWithPassword(name: string, password: string): string | undefined {
  if (!password) return `"${name}" is empty, and an empty password locks nobody out.`
  if (NOT_SHOWN.test(password))
    return `"${name}" has a letter that is not seen, such as a line end or a joiner, and nobody could type it.`
  if (password !== password.normalize('NFC'))
    return `"${name}" has letters that are written in parts, such as a Korean syllable or an accent of its own (NFD). Normalize it to NFC.`
  if (password !== password.normalize('NFKC'))
    return `"${name}" has a letter that programs replace with its usual form, such as a letter of full width, a ligature or a wide space (NFKC). Write the usual one.`
  if (!isKeptWhole(password))
    return `"${name}" is longer than the 127 bytes in UTF-8 that a PDF counts. A Korean letter takes 3.`
}
