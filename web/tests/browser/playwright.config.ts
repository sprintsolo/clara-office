import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: '.',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  timeout: 60_000,
  use: {
    baseURL: 'http://localhost:5181',
    viewport: { width: 1440, height: 900 },
    trace: 'retain-on-failure',
    // Set BROWSER_CHANNEL=chrome to use the installed Chrome instead of Playwright's Chromium.
    ...(process.env.BROWSER_CHANNEL ? { channel: process.env.BROWSER_CHANNEL } : {}),
  },
  webServer: {
    command: 'npx vite preview --port 5181 --strictPort',
    cwd: '../..',
    url: 'http://localhost:5181/sheets.html',
    reuseExistingServer: !process.env.CI,
  },
})
