import { mkdtempSync, readFileSync, renameSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import {
  chromium,
  type Browser,
  type BrowserContext,
  type ElectronApplication,
  type Page,
} from '@playwright/test'
import type { LaunchedApp, launchShell as launchDesktop } from '../../../e2e/helpers'

export { ARTIFACTS_DIR, SHELL_DIR, freeMcpPort, screenshotPath } from '../../../e2e/helpers'
export type { LaunchedApp }

const TAB_BAR = 40
const OPENS_AS_BLANK_DOCUMENT = Buffer.alloc(0)
const WINDOW = { width: 1360, height: 900 }

let browser: Promise<Browser> | undefined
const connected = () => (browser ??= chromium.connect(process.env.CLARA_OFFICE_BROWSER!))

const HOME = `<script>window.aiOffice = { newDoc() { setTimeout(() => location = NEW) } }</script>
<button class="quick-card" onclick="aiOffice.newDoc()">AI Docs</button>`

export const launchShell: typeof launchDesktop = async (options) => {
  const userDataDir = options.userDataDir ?? mkdtempSync(join(tmpdir(), 'clara-office-e2e-'))
  const context = await (
    await connected()
  ).newContext({
    viewport: { width: WINDOW.width, height: WINDOW.height - TAB_BAR },
  })
  const page = await context.newPage()
  const file = options.openFile
  page.on('download', async (download) => {
    const name = download.suggestedFilename()
    const folder = (options.settings?.defaultSaveDir as string | undefined) ?? userDataDir
    const target = file && basename(file) === name ? file : join(folder, name)
    // A test may read the file at any moment, so it changes in one step, as GenOffice saves it.
    await download.saveAs(`${target}.tmp`)
    renameSync(`${target}.tmp`, target)
  })

  const address = (name: string) =>
    `/docs.html?${new URLSearchParams({ lang: options.lang ?? 'en', file: `/files/${encodeURIComponent(name)}` })}`
  await context.route('**/files/*', (route) =>
    route.fulfill({ body: file ? readFileSync(file) : OPENS_AS_BLANK_DOCUMENT }),
  )
  await context.route('**/home.html', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: HOME.replace('NEW', JSON.stringify(address('Untitled.docx'))),
    }),
  )
  await page.goto(process.env.CLARA_OFFICE_ORIGIN + (file ? address(basename(file)) : '/home.html'))
  return { app: application(context, page), page, userDataDir }
}

const absent = (what: string): never => {
  throw new Error(`the page gives a test no ${what}`)
}
const throwOnUnknown = <T extends object>(known: T, where: string): T =>
  new Proxy(known, {
    get: (_, name) => (name in known ? known[name as keyof T] : absent(where + String(name))),
  })

function application(context: BrowserContext, page: Page): ElectronApplication {
  const evaluate = async (fn: (electron: unknown, arg: unknown) => unknown, arg: unknown) => {
    const resizing: Promise<void>[] = []
    const setContentSize = (width: number, height: number) =>
      void resizing.push(page.setViewportSize({ width, height: height - TAB_BAR }))
    const window = throwOnUnknown(
      {
        setContentSize,
        setBounds: ({ width, height }: typeof WINDOW) => setContentSize(width, height),
      },
      'window.',
    )
    const BrowserWindow = throwOnUnknown({ getAllWindows: () => [window] }, 'BrowserWindow.')
    const electron = throwOnUnknown({ BrowserWindow }, 'electron.')
    if (fn.length === 0) absent('main process globals')
    const value = await fn(electron, arg)
    await Promise.all(resizing)
    return value
  }
  return throwOnUnknown(
    { evaluate, windows: () => [page], close: () => context.close() },
    'app.',
  ) as unknown as ElectronApplication
}

export async function closeAndSaveVideo({ app }: LaunchedApp): Promise<undefined> {
  await app.close()
}

export async function waitForPageWithUrl(app: ElectronApplication, part: string): Promise<Page> {
  if (part !== '://docs/') absent(`window at ${part}`)
  const page = app.windows()[0]!
  await page.waitForURL('**/docs.html?*')
  return page
}
