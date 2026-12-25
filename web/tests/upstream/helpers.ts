import { EventEmitter } from 'node:events'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import {
  _electron,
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
const SLIDES_STANDALONE_WINDOW = { width: 1280, height: 840 }

let browser: Promise<Browser> | undefined
const connected = () => (browser ??= chromium.connect(process.env.CLARA_OFFICE_BROWSER!))

async function registerServedFile(filePath: string): Promise<{ id: string; url: string }> {
  const response = await fetch(`${process.env.CLARA_OFFICE_ORIGIN}/__upstream_file`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ path: filePath }),
  })
  if (!response.ok) throw new Error(`failed to register file: HTTP ${response.status}`)
  const { id } = (await response.json()) as { id: string }
  return { id, url: `/__upstream_files/${id}/${encodeURIComponent(basename(filePath))}` }
}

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
  if (/\.(?:pptx|ppt|odp|otp|potx|ppsx|pptm)$/i.test(file)) return 'slides'
  if (/\.(?:docx|doc|rtf)$/i.test(file)) return 'docs'
  return fallback
}

interface LaunchEditorOptions {
  editor: Editor
  standalone: boolean
  userDataDir?: string
  lang?: string
  settings?: Record<string, unknown>
  openFile?: string
  env?: Record<string, string>
}

async function launchEditor(options: LaunchEditorOptions): Promise<LaunchedApp> {
  const { editor, standalone } = options
  const userDataDir = options.userDataDir ?? mkdtempSync(join(tmpdir(), 'clara-office-e2e-'))
  mkdirSync(userDataDir, { recursive: true })
  const locale = options.env?.GENOFFICE_NUMBER_LOCALE
  const windowSize = standalone
    ? SLIDES_STANDALONE_WINDOW
    : editor === 'sheets'
      ? SHEETS_WINDOW
      : WINDOW
  const tabBar = standalone ? 0 : TAB_BAR
  const context = await (
    await connected()
  ).newContext({
    viewport: { width: windowSize.width, height: windowSize.height - tabBar },
    ...(locale ? { locale } : {}),
    ...(editor !== 'docs' ? { permissions: ['clipboard-read', 'clipboard-write'] } : {}),
    storageState: storageByUserDataDir.get(userDataDir),
  })
  const attachPage = (targetPage: Page) => {
    targetPage.url = () =>
      targetPage
        .mainFrame()
        .url()
        .replace(/^.*\/(docs|sheets|slides)\.html/, 'app://$1/')
  }
  const page = await context.newPage()
  attachPage(page)
  context.on('page', attachPage)

  const file = options.openFile
  const saveTargets = new Map<string, string>()
  let saved = Promise.resolve()
  const targetPath = (name: string) => {
    const folder = (options.settings?.defaultSaveDir as string | undefined) ?? userDataDir
    return saveTargets.get(name) ?? (file && basename(file) === name ? file : join(folder, name))
  }
  const writeSavedBytes = (name: string, bytes: Uint8Array) => {
    const target = targetPath(name)
    mkdirSync(dirname(target), { recursive: true })
    // A test may read the file at any moment, so it changes in one step, as GenOffice saves it.
    writeFileSync(`${target}.tmp`, bytes)
    renameSync(`${target}.tmp`, target)
  }
  const keep = async (download: Download) => {
    const target = targetPath(download.suggestedFilename())
    mkdirSync(dirname(target), { recursive: true })
    await download.saveAs(`${target}.tmp`)
    renameSync(`${target}.tmp`, target)
  }
  page.on('download', (download) => {
    saved = saved.then(() => keep(download))
  })

  if (editor === 'slides') {
    await context.exposeFunction('__upstreamSaved', async (name: string, base64: string) => {
      const done = saved.then(() => writeSavedBytes(name, Buffer.from(base64, 'base64')))
      saved = done
      await done
    })
  }

  const dialogs: DialogStubs = {
    showSaveDialog: undefined,
    showMessageBox: undefined,
    showOpenDialog: undefined,
  }
  if (editor !== 'docs') {
    let openSeq = 0
    await context.exposeFunction('__upstreamDialog', async (what: DialogKind, opts: unknown) => {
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
      if (what === 'open' && dialogs.showOpenDialog) {
        const result = await dialogs.showOpenDialog(opts)
        if (!result.canceled && result.filePaths?.length) {
          const files: { path: string; name: string; base64: string }[] = []
          const mappedPaths = result.filePaths.map((filePath) => {
            if (existsSync(filePath) && statSync(filePath).isFile()) {
              const name = basename(filePath)
              const workPath = `/work/open-${++openSeq}/${name}`
              saveTargets.set(name, filePath)
              files.push({
                path: workPath,
                name,
                base64: readFileSync(filePath).toString('base64'),
              })
              return workPath
            }
            return filePath
          })
          return { value: { ...result, filePaths: mappedPaths }, files }
        }
        return { value: result, files: [] }
      }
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

  await installWorkerHook(context, userDataDir, options.settings, editor === 'slides')

  const lang = options.lang ?? (options.settings?.lang as string | undefined) ?? 'en'
  const address = (target: Editor, query: { file?: string }) =>
    `/${target}.html?${new URLSearchParams({ lang, ...query })}`
  let servedId: string | undefined
  let fileUrl: string | undefined
  if (file) {
    const registered = await registerServedFile(file)
    servedId = registered.id
    fileUrl = registered.url
  }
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
      (fileUrl
        ? address(editorForFile(file, editor), { file: fileUrl })
        : standalone
          ? address(editor, {})
          : '/home.html'),
  )
  const proc = Object.assign(new EventEmitter(), {
    pid: 0,
    exitCode: null as number | null,
    signalCode: null as string | null,
    kill(signal = 'SIGTERM') {
      if (this.exitCode === null && this.signalCode === null) {
        this.signalCode = signal
        void close().finally(() => emitExit(null, signal))
      }
      return true
    },
  })
  let exited = false
  const emitExit = (code: number | null, signal: string | null) => {
    if (exited) return
    exited = true
    proc.emit('exit', code, signal)
  }
  let closed = false
  const close = async () => {
    if (closed) return
    closed = true
    try {
      await saved
      storageByUserDataDir.set(userDataDir, await context.storageState())
    } catch {
      /* context already closed */
    } finally {
      if (servedId)
        await fetch(`${process.env.CLARA_OFFICE_ORIGIN}/__upstream_file/${servedId}`, {
          method: 'DELETE',
        }).catch(() => {})
      await context.close().catch(() => {})
      if (proc.exitCode === null && proc.signalCode === null) {
        proc.exitCode = 0
        emitExit(0, null)
      }
    }
  }
  const app = application({
    editor,
    context,
    page,
    dialogs,
    windowSize,
    tabBar,
    userDataDir,
    proc,
    close,
  })
  sessions.set(app, { editor, context, page })
  return { app, page, userDataDir }
}

export const launchShell: typeof launchDesktop = (options) =>
  launchEditor({ ...options, editor: currentEditor(), standalone: false })

export function holdEvaluations(): void {}

type ElectronLaunchOptions = Parameters<typeof _electron.launch>[0]
_electron.launch = (async (options: ElectronLaunchOptions = {}) => {
  const args = options.args ?? []
  const env = options.env as Record<string, string> | undefined
  const appArgIndex = args.findIndex((arg) => /(?:^|[/\\])apps[/\\]slides$/.test(arg))
  const openFile =
    appArgIndex >= 0
      ? args.slice(appArgIndex + 1).find((arg) => !arg.startsWith('-'))
      : args.find((arg) => /\.(?:pptx|ppt|odp|otp|potx|ppsx|pptm)$/i.test(arg))
  const launched = await launchEditor({
    editor: 'slides',
    standalone: true,
    openFile,
    userDataDir: env?.GENOFFICE_USER_DATA,
    lang: env?.GENOFFICE_LANG,
    env,
  })
  return launched.app
}) as typeof _electron.launch

async function installWorkerHook(
  context: BrowserContext,
  folder: string,
  extraSettings?: Record<string, unknown>,
  interceptSaved = false,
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
  await context.addInitScript(
    ({ files, syncSaved }) => {
      type StubFlags = Partial<Record<DialogKind, boolean>>
      type UpstreamWindow = Window & {
        __upstreamWorker?: globalThis.Worker
        __upstreamStubbedDialogs?: StubFlags
        __upstreamDialog?: (what: DialogKind, options: unknown) => Promise<unknown>
        __upstreamSaved?: (name: string, base64: string) => Promise<void>
      }
      const toBase64 = (bytes: Uint8Array): string => {
        const chunks: string[] = []
        for (let i = 0; i < bytes.length; i += 0x8000)
          chunks.push(String.fromCharCode(...bytes.subarray(i, i + 0x8000)))
        return btoa(chunks.join(''))
      }
      window.Worker = class extends Worker {
        constructor(...args: ConstructorParameters<typeof Worker>) {
          super(...args)
          if (!/(?:docs|sheets|slides)\.worker/.test(String(args[0]))) return
          const host = window as UpstreamWindow
          host.__upstreamWorker = this
          let pendingSaved: Promise<void> | null = null
          const flushed = new WeakSet<Event>()
          this.addEventListener('message', (event: MessageEvent<ToPage>) => {
            if (flushed.has(event)) return
            const { data } = event
            if (data.type === 'ready')
              for (const { name, text } of files)
                this.postMessage({
                  type: 'file',
                  path: `/home/.app/${name}`,
                  file: new File([text], name),
                } satisfies ToWorker)
            if (data.type === 'opened') document.documentElement.dataset.opened = ''
            if (syncSaved && data.type === 'saved' && host.__upstreamSaved) {
              event.stopImmediatePropagation()
              const next = (pendingSaved ?? Promise.resolve()).then(() =>
                host.__upstreamSaved!(data.name, toBase64(data.bytes)),
              )
              pendingSaved = next.finally(() => {
                if (pendingSaved === next) pendingSaved = null
              })
              return
            }
            if (syncSaved && data.type === 'result' && pendingSaved) {
              event.stopImmediatePropagation()
              const wait = pendingSaved
              void wait.finally(() => {
                const replay = new MessageEvent('message', { data })
                flushed.add(replay)
                this.dispatchEvent(replay)
              })
              return
            }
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
              void host.__upstreamDialog(data.what, data.options).then((answer) => {
                if (
                  data.what === 'open' &&
                  answer &&
                  typeof answer === 'object' &&
                  'files' in answer
                ) {
                  const { value, files: picked } = answer as {
                    value: unknown
                    files: { path: string; name: string; base64: string }[]
                  }
                  for (const item of picked) {
                    const binary = atob(item.base64)
                    const bytes = new Uint8Array(binary.length)
                    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
                    this.postMessage({
                      type: 'file',
                      path: item.path,
                      file: new File([bytes], item.name),
                    } satisfies ToWorker)
                  }
                  this.postMessage({ type: 'answer', id: data.id, value } satisfies ToWorker)
                  return
                }
                this.postMessage({ type: 'answer', id: data.id, value: answer } satisfies ToWorker)
              })
            }
          })
        }
      }
    },
    { files: settings, syncSaved: interceptSaved },
  )
}

const absent = (what: string): never => {
  throw new Error(`the page gives a test no ${what}`)
}
const throwOnUnknown = <T extends object>(known: T, where: string): T =>
  new Proxy(known, {
    get: (_, name) =>
      name in known
        ? known[name as keyof T]
        : name === 'then' || typeof name === 'symbol'
          ? undefined
          : absent(where + String(name)),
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
        enabled: entry.type === 'separator' ? true : (entry.enabled ?? true),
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
  tabBar,
  userDataDir,
  proc,
  close,
}: {
  editor: Editor
  context: BrowserContext
  page: Page
  dialogs: DialogStubs
  windowSize: typeof WINDOW
  tabBar: number
  userDataDir: string
  proc: EventEmitter & { pid: number; exitCode: number | null; signalCode: string | null }
  close: () => Promise<void>
}): ElectronApplication {
  const size = { width: windowSize.width, height: windowSize.height }
  let syncedDialogs = ''
  const evaluate = async (fn: (electron: unknown, arg: unknown) => unknown, arg: unknown) => {
    const resizing: Promise<void>[] = []
    const setContentSize = (width: number, height: number) => {
      size.width = width
      size.height = height
      resizing.push(page.setViewportSize({ width, height: height - tabBar }))
    }
    const sent: [string, unknown[]][] = []
    const wc = throwOnUnknown(
      {
        getURL: () => page.url(),
        send: (channel: string, ...args: unknown[]) => void sent.push([channel, args]),
      },
      'webContents.',
    )
    const win = throwOnUnknown(
      editor === 'docs'
        ? {
            getContentSize: () => [size.width, size.height],
            setContentSize,
            setBounds: ({ width, height }: typeof WINDOW) => setContentSize(width, height),
          }
        : {
            getContentSize: () => [size.width, size.height],
            setContentSize,
            setBounds: ({ width, height }: typeof WINDOW) => setContentSize(width, height),
            webContents: wc,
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
    const webContents = throwOnUnknown({ getAllWebContents: () => [wc] }, 'webContents.')
    const electronApp = throwOnUnknown(
      {
        setPath() {},
        getPath: (name: string) =>
          name === 'userData' ? userDataDir : absent(`electron.app.getPath(${name})`),
      },
      'electron.app.',
    )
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
    editor === 'docs'
      ? { evaluate, windows: () => [page], close }
      : {
          evaluate,
          windows: () => (editor === 'slides' ? context.pages() : [page]),
          firstWindow: async () => page,
          context: () => context,
          process: () => proc,
          waitForEvent: (event: string, options?: unknown) =>
            event === 'window'
              ? context.waitForEvent('page', options as never)
              : absent(`app.waitForEvent(${event})`),
          close,
        },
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
