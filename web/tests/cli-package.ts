import { cpSync } from 'node:fs'

/** Windows has no signals that a program can answer, and npm makes a `.cmd` file there where it makes a link elsewhere. */
export const ON_WINDOWS = process.platform === 'win32'

export const placesOf = (home: string, temporary: string): Record<string, string> =>
  ON_WINDOWS
    ? { USERPROFILE: home, TEMP: temporary, TMP: temporary }
    : { HOME: home, TMPDIR: temporary }

export async function putPackage(folder: string): Promise<void> {
  const installed = process.env.CLARA_OFFICE_PACKAGE
  if (installed) return cpSync(installed, folder, { recursive: true, dereference: true })
  const { bundleCli } = await import('../scripts/build-cli.mjs')
  await bundleCli(folder)
}
