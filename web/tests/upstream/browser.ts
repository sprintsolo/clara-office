import { chromium } from '@playwright/test'

/** Playwright starts a new worker after every failed test, so the browser is not a worker's. */
export default async function startBrowser(): Promise<() => Promise<void>> {
  const server = await chromium.launchServer({ channel: process.env.BROWSER_CHANNEL })
  process.env.CLARA_OFFICE_BROWSER = server.wsEndpoint()
  return () => server.close()
}
