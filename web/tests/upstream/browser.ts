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
  return async () => {
    let closeTimer: ReturnType<typeof setTimeout> | undefined
    let killTimer: ReturnType<typeof setTimeout> | undefined
    try {
      await Promise.race([
        server.close().catch(() => {}),
        new Promise<void>((resolve) => {
          closeTimer = setTimeout(() => {
            void server
              .kill()
              .catch(() => {})
              .finally(resolve)
            const proc = server.process()
            for (const stream of proc?.stdio ?? []) stream?.destroy()
            proc?.unref()
            killTimer = setTimeout(resolve, 2_000)
            killTimer.unref()
          }, 3_000)
          closeTimer.unref()
        }),
      ])
    } finally {
      if (closeTimer) clearTimeout(closeTimer)
      if (killTimer) clearTimeout(killTimer)
    }
  }
}
