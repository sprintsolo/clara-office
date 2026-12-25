import { cpSync } from 'node:fs'

/** Windows has no signals that a program can answer, and npm makes a `.cmd` file there where it makes a link elsewhere. */
export const ON_WINDOWS = process.platform === 'win32'

export const placesOf = (home: string, temporary: string): Record<string, string> =>
  ON_WINDOWS
    ? { USERPROFILE: home, TEMP: temporary, TMP: temporary }
    : { HOME: home, TMPDIR: temporary }

export const putPackage = (folder: string): void =>
  cpSync(process.env.CLARA_OFFICE_PACKAGE!, folder, { recursive: true, dereference: true })
