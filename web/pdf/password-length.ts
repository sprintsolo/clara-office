/** ISO 32000-2, 7.6.4.3.3: a PDF counts no more bytes of a password. */
const MOST_BYTES = 127

/** Whether every letter of a password would count. */
export const isKeptWhole = (password: string): boolean =>
  new TextEncoder().encode(password).length <= MOST_BYTES && !password.includes('\0')
