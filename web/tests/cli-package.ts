import { cpSync } from 'node:fs'

/** Windows has no signals that a program can answer, and npm makes a `.cmd` file there where it makes a link elsewhere. */
export const ON_WINDOWS = process.platform === 'win32'

/** The home folder and the temporary folder of a program that is started with these variables. */
export const placesOf = (home: string, temporary: string) =>
  ON_WINDOWS
    ? { USERPROFILE: home, TEMP: temporary, TMP: temporary }
    : { HOME: home, TMPDIR: temporary }

/** Puts the npm package in a folder: the installed one that CLARA_OFFICE_PACKAGE names, or one built from the sources. */
export async function putPackage(folder: string): Promise<void> {
  const installed = process.env.CLARA_OFFICE_PACKAGE
  if (installed) return cpSync(installed, folder, { recursive: true, dereference: true })
  const { bundleCli } = await import('../scripts/build-cli.mjs')
  await bundleCli(folder)
}
