import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { extname, join, relative } from 'node:path'
import { chromium, type Page, type Route } from 'playwright-core'

const SITE = 'https://office.invalid'
const SITE_OF_FILE_CONTENT = 'https://content.invalid/'
const PRINTS_A_NOTICE_WHEN_MISSING = /^\/spelling\//
const PAGES = join(__dirname, 'pages')
const IN_THE_PAGE = ['blob:', 'data:']
const TYPES: Record<string, string> = {
  '.css': 'text/css',
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.wasm': 'application/wasm',
}
const POLICY_FOR_CONTENT = `default-src 'none'; style-src 'unsafe-inline'; img-src data: ${SITE}; font-src data: ${SITE}`
const WINDOW_OF_DOCS_EXPORT = { width: 1360, height: 900 }

export class NotStarted extends Error {}

function notStarted({ message }: Error): never {
  throw new NotStarted(message)
}

export type Office = {
  newPage(): Promise<Page>
  show(page: Page, address: string): Promise<void>
  showContent(page: Page, html: string): Promise<void>
  serve(name: string, body: Uint8Array): string
  hasCrashed(): Promise<boolean>
  close(): Promise<void>
}

/**
 * On macOS, Chromium asks the system for a pause of App Nap as it starts, and sometimes waits for
 * the answer without end. It does not ask when App Nap is off for it. Playwright takes no argument
 * without a dash, and macOS no value with one.
 */
function withoutAppNap(chromium: string) {
  const executablePath = join(tmpdir(), 'chromium-without-app-nap')
  const script = '#!/bin/sh\nexec "$CHROMIUM" -NSAppSleepDisabled YES "$@"\n'
  writeFileSync(executablePath, script, { mode: 0o755 })
  return { executablePath, env: { ...process.env, CHROMIUM: chromium } }
}

export async function openOffice(
  installed: string,
  onCrash: (reason: Error) => void,
): Promise<Office> {
  const browser = await chromium
    .launch({
      ...(process.platform === 'darwin' ? withoutAppNap(installed) : { executablePath: installed }),
      chromiumSandbox: true,
      args: ['--host-resolver-rules=MAP * ~NOTFOUND'],
      timeout: 0,
      handleSIGINT: false,
      handleSIGTERM: false,
      handleSIGHUP: false,
    })
    .catch(notStarted)
  const context = await browser
    .newContext({ viewport: WINDOW_OF_DOCS_EXPORT, locale: 'en-US' })
    .catch(notStarted)
  context.setDefaultTimeout(0)
  const files = new Map<string, () => Uint8Array>()
  const serve = (name: string, read: () => Uint8Array) => {
    const { pathname, href } = new URL(name, SITE)
    files.set(pathname, read)
    return href
  }
  for (const entry of readdirSync(PAGES, { recursive: true, withFileTypes: true })) {
    const path = join(entry.parentPath, entry.name)
    if (entry.isFile()) serve(relative(PAGES, path), () => readFileSync(path))
  }
  const answerRequest = (route: Route) => {
    const { origin, pathname, protocol } = new URL(route.request().url())
    if (IN_THE_PAGE.includes(protocol)) return route.continue()
    if (origin !== SITE) return route.abort()
    if (PRINTS_A_NOTICE_WHEN_MISSING.test(pathname)) return
    const read = files.get(pathname)
    if (!read) return route.fulfill({ status: 404 })
    return route.fulfill({
      body: Buffer.from(read()),
      contentType: TYPES[extname(pathname)] ?? 'application/octet-stream',
      headers: { 'access-control-allow-origin': '*', 'x-content-type-options': 'nosniff' },
    })
  }
  await context.route('**', answerRequest).catch(notStarted)
  let isClosing = false
  let hasLostAPage = false
  const isAnswering = () =>
    context.cookies().then(
      () => true,
      () => false,
    )
  return {
    async newPage() {
      const page = await context.newPage()
      const lose = (reason: string) => () => {
        if (isClosing) return
        hasLostAPage = true
        onCrash(new Error(reason))
      }
      page.once('crash', lose('A page of the browser crashed.'))
      page.once('close', lose('The browser ended before the file was printed.'))
      return page
    },
    show: async (page, address) => void (await page.goto(`${SITE}/${address}`)),
    async showContent(page, html) {
      const headers = { 'content-security-policy': POLICY_FOR_CONTENT }
      await page.unroute(SITE_OF_FILE_CONTENT)
      await page.route(SITE_OF_FILE_CONTENT, (route) =>
        route.fulfill({ body: html, contentType: 'text/html; charset=utf-8', headers }),
      )
      await page.goto(SITE_OF_FILE_CONTENT)
    },
    serve: (name, body) => serve(name, () => body),
    hasCrashed: async () => !isClosing && (!(await isAnswering()) || hasLostAPage),
    close() {
      isClosing = true
      return browser.close()
    },
  }
}
