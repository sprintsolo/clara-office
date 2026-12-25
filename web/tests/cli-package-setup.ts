import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { bundleCli } from '../scripts/build-cli.mjs'

/** Bundling takes most of a gigabyte of memory, and the test files run at the same time. */
export default async function bundleOnce() {
  if (process.env.CLARA_OFFICE_PACKAGE) return
  const folder = mkdtempSync(join(tmpdir(), 'clara-office-package-'))
  await bundleCli(folder)
  process.env.CLARA_OFFICE_PACKAGE = folder
  return () => rmSync(folder, { recursive: true })
}
