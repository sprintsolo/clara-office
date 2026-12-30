import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { defineConfig } from '@playwright/test'
import { steadyChrome } from './chrome'

const web = fileURLToPath(new URL('../..', import.meta.url))
const portOfThisCheckout =
  20_000 + (createHash('sha256').update(web).digest().readUInt16BE() % 20_000)
const origin = `http://localhost:${portOfThisCheckout}`

export default defineConfig({
  testDir: '.',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  timeout: 60_000,
  use: {
    baseURL: origin,
    viewport: { width: 1440, height: 900 },
    trace: 'retain-on-failure',
    // Set BROWSER_CHANNEL=chrome to use the installed Chrome instead of Playwright's Chromium.
    ...(process.env.BROWSER_CHANNEL ? { channel: process.env.BROWSER_CHANNEL } : {}),
    launchOptions: steadyChrome,
  },
  webServer: {
    command: `npx vite preview --port ${portOfThisCheckout} --strictPort`,
    cwd: web,
    url: `${origin}/sheets.html`,
    reuseExistingServer: false,
  },
})
