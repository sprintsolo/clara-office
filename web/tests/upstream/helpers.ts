import { mkdtempSync, readdirSync, readFileSync, renameSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import {
  chromium,
  type Browser,
  type BrowserContext,
  type Download,
  type ElectronApplication,
  type Page,
  type Worker,
} from '@playwright/test'
import type { MenuAction, MenuEntry, ToPage, ToWorker } from '../../runtime/protocol'
import type { LaunchedApp, launchShell as launchDesktop } from '../../../e2e/helpers'

export { ARTIFACTS_DIR, SHELL_DIR, freeMcpPort, screenshotPath } from '../../../e2e/helpers'
export type { LaunchedApp }

const TAB_BAR = 40
const WINDOW = { width: 1360, height: 900 }

let browser: Promise<Browser> | undefined
const connected = () => (browser ??= chromium.connect(process.env.CLARA_OFFICE_BROWSER!))

const storageByUserDataDir = new Map<string, Awaited<ReturnType<BrowserContext['storageState']>>>()

const HOME = `<script>window.aiOffice = { newDoc() { setTimeout(() => location = NEW) } }</script>
<button class="quick-card" onclick="aiOffice.newDoc()">AI Docs</button>`

export const launchShell: typeof launchDesktop = async (options) => {
  const userDataDir = options.userDataDir ?? mkdtempSync(join(tmpdir(), 'clara-office-e2e-'))
  const context = await (
    await connected()
  ).newContext({
    viewport: { width: WINDOW.width, height: WINDOW.height - TAB_BAR },
    storageState: storageByUserDataDir.get(userDataDir),
  })
  const page = await context.newPage()
  page.url = () =>
    page
      .mainFrame()
      .url()
      .replace(/^.*\/docs\.html/, 'app://docs/')
  const file = options.openFile
  let saved = Promise.resolve()
  const keep = async (download: Download) => {
    const name = download.suggestedFilename()
    const folder = (options.settings?.defaultSaveDir as string | undefined) ?? userDataDir
    const target = file && basename(file) === name ? file : join(folder, name)
    // A test may read the file at any moment, so it changes in one step, as GenOffice saves it.
    await download.saveAs(`${target}.tmp`)
    renameSync(`${target}.tmp`, target)
  }
  page.on('download', (download) => {
    saved = saved.then(() => keep(download))
  })

  await copySettingsToWorkerDisk(page, userDataDir)
  const address = (query: { file?: string }) =>
    `/docs.html?${new URLSearchParams({ lang: options.lang ?? 'en', ...query })}`
  if (file)
    await context.route('**/files/*', (route) => route.fulfill({ body: readFileSync(file) }))
  await context.route('**/home.html', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: HOME.replace('NEW', JSON.stringify(address({}))),
    }),
  )
  await page.goto(
    process.env.CLARA_OFFICE_ORIGIN +
      (file ? address({ file: `/files/${encodeURIComponent(basename(file))}` }) : '/home.html'),
  )
  const close = async () => {
    try {
      await saved
      storageByUserDataDir.set(userDataDir, await context.storageState())
    } finally {
      await context.close()
    }
  }
  return { app: application(page, close), page, userDataDir }
}

async function copySettingsToWorkerDisk(page: Page, folder: string): Promise<void> {
  const settings = readdirSync(folder)
    .filter((name) => name.endsWith('.json'))
    .map((name) => ({ name, text: readFileSync(join(folder, name), 'utf8') }))
  await page.addInitScript((files) => {
    window.Worker = class extends Worker {
      constructor(...args: ConstructorParameters<typeof Worker>) {
        super(...args)
        if (!String(args[0]).includes('docs.worker')) return
        this.addEventListener('message', ({ data }: MessageEvent<ToPage>) => {
          if (data.type === 'opened') document.documentElement.dataset.opened = ''
        })
        for (const { name, text } of files)
          this.postMessage({
            type: 'file',
            path: `/home/.app/${name}`,
            file: new File([text], name),
          } satisfies ToWorker)
      }
    }
  }, settings)
}

const absent = (what: string): never => {
  throw new Error(`the page gives a test no ${what}`)
}
const throwOnUnknown = <T extends object>(known: T, where: string): T =>
  new Proxy(known, {
    get: (_, name) => (name in known ? known[name as keyof T] : absent(where + String(name))),
  })

const tellWorker = (worker: Worker, message: ToWorker): Promise<unknown> =>
  worker.evaluate(
    (data) =>
      new Promise((resolve, reject) => {
        const post = self.postMessage
        self.postMessage = (answer: ToPage, ...rest: unknown[]) => {
          if (answer.type === 'failed') reject(new Error(answer.message))
          if (data.type !== 'invoke' || answer.type !== 'result' || answer.id !== data.id)
            return Reflect.apply(post, self, [answer, ...rest])
          if (answer.error === undefined) resolve(answer.value)
          else reject(new Error(answer.error))
        }
        dispatchEvent(new MessageEvent('message', { data }))
        setTimeout(() => {
          self.postMessage = post
          resolve(undefined)
        })
      }),
    message,
  )

async function openedWorker(page: Page): Promise<Worker | undefined> {
  if (!page.mainFrame().url().includes('/docs.html')) return undefined
  await page.locator('html[data-opened]').waitFor({ state: 'attached' })
  return page.workers().find((worker) => worker.url().includes('docs.worker'))
}

function electronMenuOf(
  entries: MenuEntry[],
  choose: (action: MenuAction) => void,
): { items: object[] } {
  const items = entries.map((entry) => {
    const command = entry.type === 'command' ? entry : undefined
    const action = command?.action
    return throwOnUnknown(
      {
        type: command ? (command.checked === undefined ? 'normal' : 'checkbox') : entry.type,
        label: entry.type === 'separator' ? '' : entry.label,
        enabled: command?.enabled ?? true,
        checked: command?.checked ?? false,
        accelerator: command?.accelerator,
        role: action && 'role' in action ? action.role.toLowerCase() : undefined,
        submenu: entry.type === 'submenu' ? electronMenuOf(entry.entries, choose) : undefined,
        click: () => action && choose(action),
      },
      'menu item.',
    )
  })
  return throwOnUnknown({ items }, 'menu.')
}

function application(page: Page, close: () => Promise<void>): ElectronApplication {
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
    const worker = await openedWorker(page)
    const chosen: number[] = []
    const menu =
      worker &&
      electronMenuOf(
        (await tellWorker(worker, {
          type: 'invoke',
          id: -1,
          channel: 'application-menu',
          args: [],
        })) as MenuEntry[],
        (action) => ('id' in action ? chosen.push(action.id) : absent(`menu role ${action.role}`)),
      )
    const Menu = throwOnUnknown({ getApplicationMenu: () => menu ?? null }, 'Menu.')
    const electron = throwOnUnknown({ BrowserWindow, Menu }, 'electron.')
    if (fn.length === 0) absent('main process globals')
    const value = await fn(electron, arg)
    await Promise.all(resizing)
    for (const id of chosen)
      await tellWorker(worker!, {
        type: 'send',
        channel: 'application-menu:choose',
        args: [id],
      })
    return value
  }
  return throwOnUnknown(
    { evaluate, windows: () => [page], close },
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
