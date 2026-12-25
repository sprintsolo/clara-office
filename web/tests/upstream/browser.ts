import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')

/** Playwright starts a new worker after every failed test, so the browser is not a worker's. */
export default async function startBrowser(): Promise<() => Promise<void>> {
  if (!existsSync(resolve(repo, 'apps/sheets/fixtures/generated/compatibility-basic.xlsx')))
    execFileSync('npm', ['run', 'fixtures', '-w', '@genoffice/sheets'], {
      cwd: repo,
      stdio: 'inherit',
    })
  const server = await chromium.launchServer({ channel: process.env.BROWSER_CHANNEL })
  process.env.CLARA_OFFICE_BROWSER = server.wsEndpoint()
  return () => server.close()
}
