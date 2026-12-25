import { mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import {
  chromium,
  test,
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

type Editor = 'docs' | 'sheets' | 'slides'
type DialogKind = 'save' | 'message' | 'open'

interface DialogStubs {
  showSaveDialog?: (...args: unknown[]) => Promise<{ canceled: boolean; filePath?: string }>
  showMessageBox?: (...args: unknown[]) => Promise<{ response: number; checkboxChecked: boolean }>
  showOpenDialog?: (...args: unknown[]) => Promise<{ canceled: boolean; filePaths: string[] }>
}

interface AppSession {
  editor: Editor
  context: BrowserContext
  page: Page
  shellPage?: Page
}

const EDITORS: readonly Editor[] = ['docs', 'sheets', 'slides']
const TAB_BAR = 40
const WINDOW = { width: 1360, height: 900 }
const SHEETS_WINDOW = { width: 1440, height: 900 }

let browser: Promise<Browser> | undefined
const connected = () => (browser ??= chromium.connect(process.env.CLARA_OFFICE_BROWSER!))

const storageByUserDataDir = new Map<string, Awaited<ReturnType<BrowserContext['storageState']>>>()
const sessions = new WeakMap<ElectronApplication, AppSession>()

const HOME = `<script>window.aiOffice = {
  newDoc() { setTimeout(() => location = NEW_DOC) },
  newSheet() { setTimeout(() => location = NEW_SHEET) },
  newSlide() { setTimeout(() => location = NEW_SLIDE) },
}</script>
<button class="quick-card" onclick="aiOffice.newDoc()">AI Docs</button>
<button class="quick-card" onclick="aiOffice.newSheet()">AI Sheets</button>
<button class="quick-card" onclick="aiOffice.newSlide()">AI Slides</button>`

function currentEditor(): Editor {
  const name = test.info().project.name
  return EDITORS.includes(name as Editor) ? (name as Editor) : 'docs'
}

function editorForFile(file: string | undefined, fallback: Editor): Editor {
  if (!file) return fallback
  if (/\.(?:xlsx|xlsm|xls|csv|tsv|ods)$/i.test(file)) return 'sheets'
  if (/\.(?:pptx|ppt)$/i.test(file)) return 'slides'
  if (/\.(?:docx|doc|rtf)$/i.test(file)) return 'docs'
  return fallback
}

export const launchShell: typeof launchDesktop = async (options) => {
  const editor = currentEditor()
  const userDataDir = options.userDataDir ?? mkdtempSync(join(tmpdir(), 'clara-office-e2e-'))
  const locale = options.env?.GENOFFICE_NUMBER_LOCALE
  const windowSize = editor === 'sheets' ? SHEETS_WINDOW : WINDOW
  const context = await (
    await connected()
  ).newContext({
    viewport: { width: windowSize.width, height: windowSize.height - TAB_BAR },
    ...(locale ? { locale } : {}),
    ...(editor !== 'docs' ? { permissions: ['clipboard-read', 'clipboard-write'] } : {}),
    storageState: storageByUserDataDir.get(userDataDir),
  })
  const page = await context.newPage()
  page.url = () =>
    page
      .mainFrame()
      .url()
      .replace(/^.*\/(docs|sheets|slides)\.html/, 'app://$1/')

  const file = options.openFile
  const saveTargets = new Map<string, string>()
  let saved = Promise.resolve()
  const keep = async (download: Download) => {
    const name = download.suggestedFilename()
    const folder = (options.settings?.defaultSaveDir as string | undefined) ?? userDataDir
    const target =
      saveTargets.get(name) ?? (file && basename(file) === name ? file : join(folder, name))
    mkdirSync(dirname(target), { recursive: true })
    // A test may read the file at any moment, so it changes in one step, as GenOffice saves it.
    await download.saveAs(`${target}.tmp`)
    renameSync(`${target}.tmp`, target)
  }
  page.on('download', (download) => {
    saved = saved.then(() => keep(download))
  })

  const dialogs: DialogStubs = {
    showSaveDialog: undefined,
    showMessageBox: undefined,
    showOpenDialog: undefined,
  }
  if (editor !== 'docs') {
    await page.exposeFunction('__upstreamDialog', async (what: DialogKind, opts: unknown) => {
      if (what === 'save' && dialogs.showSaveDialog) {
        const result = await dialogs.showSaveDialog(opts)
        if (!result.canceled && result.filePath) {
          const name = basename(result.filePath)
          saveTargets.set(name, result.filePath)
          return { canceled: false, filePath: `/work/${name}` }
        }
        return { canceled: true, filePath: '' }
      }
      if (what === 'message' && dialogs.showMessageBox) return dialogs.showMessageBox(opts)
      if (what === 'open' && dialogs.showOpenDialog) return dialogs.showOpenDialog(opts)
      return undefined
    })
  }

  const debugHooks =
    options.env?.GENOFFICE_DEBUG_HOOKS === '1' || process.env.GENOFFICE_DEBUG_HOOKS === '1'
  if (debugHooks) {
    await page.addInitScript(() => {
      ;(window as unknown as { __genofficeDebugHooks?: boolean }).__genofficeDebugHooks = true
    })
  }
  if (editor === 'sheets' && process.platform === 'darwin') {
    // GenOffice's Excel screen tests click fixed 100%-scale grid coordinates; on macOS, Sheets draws
    // 100% at 0.75x (zoom-range.ts), shifting every hardcoded coordinate off its cell. Setting
    // navigator.platform to Linux keeps 1.0x scale, so ribbon-collapse also expects Ctrl+Alt+K
    // instead of Alt+Meta+K.
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'platform', { value: 'Linux x86_64' })
    })
    const press = page.keyboard.press.bind(page.keyboard)
    page.keyboard.press = (key, opts) =>
      press(key === 'Alt+Meta+KeyK' ? 'Control+Alt+KeyK' : key, opts)
  }

  await installWorkerHook(page, userDataDir, options.settings)

  const lang = options.lang ?? (options.settings?.lang as string | undefined) ?? 'en'
  const address = (target: Editor, query: { file?: string }) =>
    `/${target}.html?${new URLSearchParams({ lang, ...query })}`
  if (file)
    await context.route('**/files/*', (route) => route.fulfill({ body: readFileSync(file) }))
  await context.route('**/home.html', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: HOME.replace('NEW_DOC', JSON.stringify(address('docs', {})))
        .replace('NEW_SHEET', JSON.stringify(address('sheets', {})))
        .replace('NEW_SLIDE', JSON.stringify(address('slides', {}))),
    }),
  )
  await page.goto(
    process.env.CLARA_OFFICE_ORIGIN +
      (file
        ? address(editorForFile(file, editor), {
            file: `/files/${encodeURIComponent(basename(file))}`,
          })
        : '/home.html'),
  )
  const close = async () => {
    try {
      await saved
      storageByUserDataDir.set(userDataDir, await context.storageState())
    } finally {
      await context.close()
    }
  }
  const app = application({ editor, context, page, dialogs, windowSize, close })
  sessions.set(app, { editor, context, page })
  return { app, page, userDataDir }
}

async function installWorkerHook(
  page: Page,
  folder: string,
  extraSettings?: Record<string, unknown>,
): Promise<void> {
  const settings = readdirSync(folder)
    .filter((name) => name.endsWith('.json'))
    .map((name) => ({ name, text: readFileSync(join(folder, name), 'utf8') }))
  if (extraSettings) {
    const forwarded = Object.fromEntries(
      Object.entries(extraSettings).filter(([key]) => key !== 'defaultSaveDir' && key !== 'lang'),
    )
    if (Object.keys(forwarded).length > 0) {
      const existing = settings.find(({ name }) => name === 'app-settings.json')
      const merged = { ...(existing ? JSON.parse(existing.text) : {}), ...forwarded }
      if (existing) existing.text = JSON.stringify(merged)
      else settings.push({ name: 'app-settings.json', text: JSON.stringify(merged) })
    }
  }
  await page.addInitScript((files) => {
    type StubFlags = Partial<Record<DialogKind, boolean>>
    type UpstreamWindow = Window & {
      __upstreamWorker?: globalThis.Worker
      __upstreamStubbedDialogs?: StubFlags
      __upstreamDialog?: (what: DialogKind, options: unknown) => Promise<unknown>
    }
    window.Worker = class extends Worker {
      constructor(...args: ConstructorParameters<typeof Worker>) {
        super(...args)
        if (!/(?:docs|sheets|slides)\.worker/.test(String(args[0]))) return
        const host = window as UpstreamWindow
        host.__upstreamWorker = this
        this.addEventListener('message', (event: MessageEvent<ToPage>) => {
          const { data } = event
          if (data.type === 'ready')
            for (const { name, text } of files)
              this.postMessage({
                type: 'file',
                path: `/home/.app/${name}`,
                file: new File([text], name),
              } satisfies ToWorker)
          if (data.type === 'opened') document.documentElement.dataset.opened = ''
          if (data.type === 'result' && data.value && typeof data.value === 'object') {
            const value = data.value as {
              sessionId?: unknown
              csvPath?: unknown
              path?: unknown
              name?: unknown
            }
            if (typeof value.sessionId === 'string') {
              const queryFile = new URLSearchParams(location.search).get('file')
              const raw =
                typeof value.csvPath === 'string'
                  ? value.csvPath
                  : typeof value.path === 'string' && value.path.startsWith('/work/')
                    ? value.path
                    : queryFile
                      ? decodeURIComponent(queryFile)
                      : typeof value.name === 'string'
                        ? value.name
                        : ''
              if (raw) document.documentElement.dataset.tabTitle = raw.split('/').pop() ?? raw
            }
          }
          if (
            data.type === 'ask' &&
            (data.what === 'save' || data.what === 'message' || data.what === 'open') &&
            host.__upstreamStubbedDialogs?.[data.what] &&
            host.__upstreamDialog
          ) {
            event.stopImmediatePropagation()
            void host.__upstreamDialog(data.what, data.options).then((value) => {
              this.postMessage({ type: 'answer', id: data.id, value } satisfies ToWorker)
            })
          }
        })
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
  if (!/\/(?:docs|sheets|slides)\.html/.test(page.mainFrame().url())) return undefined
  await page.locator('html[data-opened]').waitFor({ state: 'attached' })
  return page.workers().find((worker) => /(?:docs|sheets|slides)\.worker/.test(worker.url()))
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

function application({
  editor,
  context,
  page,
  dialogs,
  windowSize,
  close,
}: {
  editor: Editor
  context: BrowserContext
  page: Page
  dialogs: DialogStubs
  windowSize: typeof WINDOW
  close: () => Promise<void>
}): ElectronApplication {
  const size = { width: windowSize.width, height: windowSize.height }
  let syncedDialogs = ''
  const evaluate = async (fn: (electron: unknown, arg: unknown) => unknown, arg: unknown) => {
    const resizing: Promise<void>[] = []
    const setContentSize = (width: number, height: number) => {
      size.width = width
      size.height = height
      resizing.push(page.setViewportSize({ width, height: height - TAB_BAR }))
    }
    const win = throwOnUnknown(
      {
        getContentSize: () => [size.width, size.height],
        setContentSize,
        setBounds: ({ width, height }: typeof WINDOW) => setContentSize(width, height),
      },
      'window.',
    )
    const BrowserWindow = throwOnUnknown({ getAllWindows: () => [win] }, 'BrowserWindow.')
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
    const sent: [string, unknown[]][] = []
    const wc = throwOnUnknown(
      {
        getURL: () => page.url(),
        send: (channel: string, ...args: unknown[]) => void sent.push([channel, args]),
      },
      'webContents.',
    )
    const webContents = throwOnUnknown({ getAllWebContents: () => [wc] }, 'webContents.')
    const electronApp = throwOnUnknown({ setPath() {} }, 'electron.app.')
    const dialog = throwOnUnknown(dialogs, 'dialog.')
    const electron = throwOnUnknown(
      editor === 'docs'
        ? { BrowserWindow, Menu }
        : { BrowserWindow, Menu, webContents, app: electronApp, dialog },
      'electron.',
    )
    if (editor === 'docs' && fn.length === 0) absent('main process globals')
    const value = await fn(electron, arg)
    await Promise.all(resizing)
    if (editor !== 'docs') {
      const flags = {
        save: Boolean(dialogs.showSaveDialog),
        message: Boolean(dialogs.showMessageBox),
        open: Boolean(dialogs.showOpenDialog),
      }
      const key = JSON.stringify(flags)
      if (key !== syncedDialogs) {
        syncedDialogs = key
        await context.addInitScript((stubbed) => {
          ;(
            window as unknown as { __upstreamStubbedDialogs?: typeof stubbed }
          ).__upstreamStubbedDialogs = stubbed
        }, flags)
        await page
          .evaluate((stubbed) => {
            ;(
              window as unknown as { __upstreamStubbedDialogs?: typeof stubbed }
            ).__upstreamStubbedDialogs = stubbed
          }, flags)
          .catch(() => {})
      }
    }
    for (const id of chosen)
      await tellWorker(worker!, {
        type: 'send',
        channel: 'application-menu:choose',
        args: [id],
      })
    for (const [channel, args] of sent)
      await page.evaluate(
        ([eventChannel, eventArgs]) => {
          const target = (window as unknown as { __upstreamWorker?: globalThis.Worker })
            .__upstreamWorker
          target?.dispatchEvent(
            new MessageEvent('message', {
              data: { type: 'event', channel: eventChannel, args: eventArgs },
            }),
          )
        },
        [channel, args] as const,
      )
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
  const session = sessions.get(app)
  const editorMatch = /^:\/\/(docs|sheets|slides)\/$/.exec(part)
  if (editorMatch) {
    const target = editorMatch[1]!
    if (session?.editor === 'docs' && target !== 'docs') absent(`window at ${part}`)
    const page = app.windows()[0]!
    await page.waitForURL(`**/${target}.html?*`)
    return page
  }
  if (part === 'shell/out' && session && session.editor !== 'docs') {
    const title = await session.page.evaluate(() => document.documentElement.dataset.tabTitle ?? '')
    const shell = (session.shellPage ??= await session.context.newPage())
    await shell.setContent(`<span class="tab-title"></span>`)
    await shell.locator('.tab-title').evaluate((el, text) => {
      el.textContent = text
    }, title)
    return shell
  }
  return absent(`window at ${part}`)
}
