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
import { basename, dirname, extname, join } from 'node:path'
import { deflateSync } from 'node:zlib'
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
import { APP_SETTINGS, KEYBOARDS } from '../../runtime/kept-names'
import {
  SET,
  type MenuAction,
  type MenuEntry,
  type ToPage,
  type ToWorker,
} from '../../runtime/protocol'
import { IS_AHEAD_OF_APPLICATION } from '../../runtime/pdf-channels'
import type { LaunchedApp, launchShell as launchDesktop } from '../../../e2e/helpers'

export {
  ARTIFACTS_DIR,
  SHELL_DIR,
  freeMcpPort,
  reveal,
  revealInGroup,
  screenshotPath,
} from '../../../e2e/helpers'
export type { LaunchedApp }

type Editor = 'docs' | 'sheets' | 'slides' | 'pdf'
type DialogKind = 'save' | 'message' | 'open'

interface DialogStubs {
  showSaveDialog?: (...args: unknown[]) => Promise<{ canceled: boolean; filePath?: string }>
  showMessageBox?: (...args: unknown[]) => Promise<{ response: number; checkboxChecked: boolean }>
  showOpenDialog?: (...args: unknown[]) => Promise<{ canceled: boolean; filePaths: string[] }>
}

interface ShellStubs {
  openExternal?: (url: string) => Promise<void> | void
  showItemInFolder?: (path: string) => void
}

interface ClipboardImage {
  png: Buffer
}

function encodePngFromBgra(pixels: Uint8Array, width: number, height: number): Buffer {
  const crcTable = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    crcTable[n] = c >>> 0
  }
  const crc32 = (data: Uint8Array) => {
    let c = 0xffffffff
    for (let i = 0; i < data.length; i++) c = crcTable[(c ^ data[i]!) & 0xff]! ^ (c >>> 8)
    return (c ^ 0xffffffff) >>> 0
  }
  const chunk = (type: string, data: Uint8Array) => {
    const out = Buffer.alloc(12 + data.length)
    out.writeUInt32BE(data.length, 0)
    out.write(type, 4, 4, 'ascii')
    out.set(data, 8)
    out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length)
    return out
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8
  ihdr[9] = 6
  const raw = Buffer.alloc((width * 4 + 1) * height)
  for (let y = 0; y < height; y++) {
    const rowOut = y * (width * 4 + 1)
    raw[rowOut] = 0
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4
      const o = rowOut + 1 + x * 4
      raw[o] = pixels[i + 2] ?? 0
      raw[o + 1] = pixels[i + 1] ?? 0
      raw[o + 2] = pixels[i] ?? 0
      raw[o + 3] = pixels[i + 3] ?? 255
    }
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

interface AppSession {
  editor: Editor
  context: BrowserContext
  page: Page
  shellPage?: Page
  syntheticPages: WeakSet<Page>
}

const EDITORS: readonly Editor[] = ['docs', 'sheets', 'slides', 'pdf']
const TAB_BAR = 40
const WINDOW = { width: 1360, height: 900 }
const SLIDES_STANDALONE_WINDOW = { width: 1280, height: 840 }
/** The desktop shows its AI pane, 360 px wide, beside the document, and the tests click where a page of that width is. */
const PDF_WINDOW = { width: WINDOW.width - 360, height: WINDOW.height }
const WINDOWS: Record<Editor, typeof WINDOW> = {
  docs: WINDOW,
  sheets: { width: 1440, height: 900 },
  slides: WINDOW,
  pdf: PDF_WINDOW,
}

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

type SavedStorageState = Awaited<ReturnType<BrowserContext['storageState']>>
const storageByUserDataDir = new Map<string, SavedStorageState>()

function seedKeptStorageState(
  base: SavedStorageState | undefined,
  editor: Editor,
  userDataDir: string,
  extraSettings?: Record<string, unknown>,
): SavedStorageState | undefined {
  const diskEntries = new Map<string, string>()
  const keyboardFile = join(userDataDir, 'docs-keyboard.json')
  if (existsSync(keyboardFile)) {
    const keyboardKey =
      process.platform === 'darwin' && editor !== 'sheets' ? KEYBOARDS.mac : KEYBOARDS.other
    diskEntries.set(keyboardKey, readFileSync(keyboardFile, 'utf8'))
  }
  const pickSettings = (source: Record<string, unknown>): Record<string, unknown> => {
    const out: Record<string, unknown> = {}
    for (const key of ['measurementUnit', 'legacyImportSkipConfirm']) {
      if (source[key] !== undefined && source[key] !== null) out[key] = source[key]
    }
    return out
  }
  const appSettingsFile = join(userDataDir, 'app-settings.json')
  if (existsSync(appSettingsFile)) {
    const parsed = JSON.parse(readFileSync(appSettingsFile, 'utf8')) as unknown
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const fromDisk = pickSettings(parsed as Record<string, unknown>)
      if (Object.keys(fromDisk).length > 0) diskEntries.set(APP_SETTINGS, JSON.stringify(fromDisk))
    }
  }
  const extraKept = extraSettings ? pickSettings(extraSettings) : {}
  if (diskEntries.size === 0 && Object.keys(extraKept).length === 0) return base

  const origin = process.env.CLARA_OFFICE_ORIGIN!
  const state: SavedStorageState = base
    ? {
        cookies: [...base.cookies],
        origins: base.origins.map((item) => ({
          origin: item.origin,
          localStorage: item.localStorage.map((pair) => ({ ...pair })),
        })),
      }
    : { cookies: [], origins: [] }
  let bucket = state.origins.find((item) => item.origin === origin)
  if (!bucket) {
    bucket = { origin, localStorage: [] }
    state.origins.push(bucket)
  }
  for (const [name, value] of diskEntries) {
    if (!bucket.localStorage.some((pair) => pair.name === name))
      bucket.localStorage.push({ name, value })
  }
  if (Object.keys(extraKept).length > 0) {
    const existing = bucket.localStorage.find((pair) => pair.name === APP_SETTINGS)
    if (existing) {
      const current = JSON.parse(existing.value) as Record<string, unknown>
      existing.value = JSON.stringify({ ...current, ...extraKept })
    } else {
      bucket.localStorage.push({ name: APP_SETTINGS, value: JSON.stringify(extraKept) })
    }
  }
  return state
}
const sessions = new WeakMap<ElectronApplication, AppSession>()

const HOME = `<script>window.aiOffice = {
  newDoc() { setTimeout(() => location = NEW_DOC) },
  newSheet() { setTimeout(() => location = NEW_SHEET) },
  newSlide() { setTimeout(() => location = NEW_SLIDE) },
  newPdf() { setTimeout(() => location = NEW_PDF) },
}</script>
<button class="quick-card" onclick="aiOffice.newDoc()">AI Docs</button>
<button class="quick-card" onclick="aiOffice.newSheet()">AI Sheets</button>
<button class="quick-card" onclick="aiOffice.newSlide()">AI Slides</button>
<button class="quick-card" disabled>Markdown</button>
<button class="quick-card" disabled>HTML</button>
<button class="quick-card" disabled>Whiteboard</button>
<button class="quick-card" onclick="aiOffice.newPdf()">PDF</button>`

function currentEditor(): Editor {
  const name = test.info().project.name
  return EDITORS.includes(name as Editor) ? (name as Editor) : 'docs'
}

function editorForFile(file: string | undefined, fallback: Editor): Editor {
  if (!file) return fallback
  if (/\.(?:xlsx|xlsm|xls|csv|tsv|ods)$/i.test(file)) return 'sheets'
  if (/\.(?:pptx|ppt|odp|otp|potx|ppsx|pptm)$/i.test(file)) return 'slides'
  if (/\.(?:docx|doc|rtf)$/i.test(file)) return 'docs'
  if (/\.pdf$/i.test(file)) return 'pdf'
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
  switches?: string[]
}

async function launchEditor(options: LaunchEditorOptions): Promise<LaunchedApp> {
  const { editor, standalone } = options
  const userDataDir = options.userDataDir ?? mkdtempSync(join(tmpdir(), 'clara-office-e2e-'))
  mkdirSync(userDataDir, { recursive: true })
  const locale = options.env?.GENOFFICE_NUMBER_LOCALE
  const scaleSwitch = options.switches?.find((s) => s.startsWith('--force-device-scale-factor='))
  const parsedScale = scaleSwitch ? Number(scaleSwitch.split('=')[1]) : Number.NaN
  const deviceScaleFactor =
    Number.isFinite(parsedScale) && parsedScale > 0 ? parsedScale : undefined
  const windowSize = standalone ? SLIDES_STANDALONE_WINDOW : WINDOWS[editor]
  const tabBar = standalone ? 0 : TAB_BAR
  const context = await (
    await connected()
  ).newContext({
    viewport: { width: windowSize.width, height: windowSize.height - tabBar },
    ...(deviceScaleFactor ? { deviceScaleFactor } : {}),
    ...(locale ? { locale } : {}),
    permissions: ['clipboard-read', 'clipboard-write'],
    storageState: seedKeptStorageState(
      storageByUserDataDir.get(userDataDir),
      editor,
      userDataDir,
      options.settings,
    ),
  })
  const file = options.openFile
  const saveTargets = new Map<string, string>()
  let saved = Promise.resolve()
  const toAppUrl = (url: string) => url.replace(/^.*\/(docs|sheets|slides|pdf)\.html/, 'app://$1/')

  const targetPath = (name: string) => {
    const folder = (options.settings?.defaultSaveDir as string | undefined) ?? userDataDir
    const exact = saveTargets.get(name)
    if (exact) return exact
    const stem = name.replace(/\.[^.]+$/, '')
    const byStem = stem !== name ? saveTargets.get(stem) : undefined
    if (byStem) return `${byStem}${extname(name)}`
    return file && basename(file) === name ? file : join(folder, name)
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

  let activePage!: Page
  const syntheticPages = new WeakSet<Page>()
  const isChildPage = (targetPage: Page) => /[?&]window=/.test(targetPage.mainFrame().url())
  const isEditorPage = (targetPage: Page) =>
    !targetPage.isClosed() && !syntheticPages.has(targetPage) && !isChildPage(targetPage)
  const pickActivePage = () => {
    if (isEditorPage(activePage)) return activePage
    const open = context.pages().filter(isEditorPage)
    return (activePage = open.at(-1) ?? activePage)
  }
  const attachPage = (targetPage: Page) => {
    targetPage.url = () => toAppUrl(targetPage.mainFrame().url())
    const evaluateOrig = targetPage.evaluate.bind(targetPage)
    targetPage.evaluate = (async (pageFunction: unknown, arg?: unknown) => {
      const value = await evaluateOrig(pageFunction as never, arg as never)
      if (typeof value === 'string' && value === targetPage.mainFrame().url())
        return toAppUrl(value)
      return value
    }) as typeof targetPage.evaluate
    const bringToFrontOrig = targetPage.bringToFront.bind(targetPage)
    targetPage.bringToFront = async () => {
      if (isEditorPage(targetPage)) activePage = targetPage
      return bringToFrontOrig()
    }
    targetPage.on('download', (download) => {
      saved = saved.then(() => keep(download)).catch(() => {})
    })
  }
  const page = await context.newPage()
  activePage = page
  attachPage(page)
  context.on('page', (newPage) => {
    if (isEditorPage(newPage)) activePage = newPage
    attachPage(newPage)
  })

  if (editor !== 'sheets') {
    await context.exposeFunction('__upstreamSaved', async (name: string, base64: string) => {
      const done = saved.then(() => writeSavedBytes(name, Buffer.from(base64, 'base64')))
      saved = done.catch(() => {})
      await done
    })
  }

  const dialogs: DialogStubs = {
    showSaveDialog: undefined,
    showMessageBox: undefined,
    showOpenDialog: undefined,
  }
  const shellStubs: ShellStubs = {
    openExternal: undefined,
    showItemInFolder: undefined,
  }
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
            if (!saveTargets.has(name) && (!file || basename(file) !== name))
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
  await context.exposeFunction('__upstreamShell', async (what: string, url: string) => {
    if (what === 'openExternal' && shellStubs.openExternal) await shellStubs.openExternal(url)
  })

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

  const lang = options.lang ?? (options.settings?.lang as string | undefined) ?? 'en'
  const address = (target: Editor, query: { file?: string }) =>
    `/${target}.html?${new URLSearchParams({ lang, ...query })}`
  if (editor === 'docs') {
    await context.exposeFunction('__upstreamNewDoc', async () => {
      const next = await context.newPage()
      await next.goto(process.env.CLARA_OFFICE_ORIGIN + address('docs', {}))
    })
  }
  await installWorkerHook(context, userDataDir, options.settings, editor !== 'sheets')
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
        .replace('NEW_SLIDE', JSON.stringify(address('slides', {})))
        .replace('NEW_PDF', JSON.stringify(address('pdf', {}))),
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
    getPage: pickActivePage,
    dialogs,
    shellStubs,
    windowSize,
    tabBar,
    userDataDir,
    proc,
    close,
  })
  sessions.set(app, { editor, context, page, syntheticPages })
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
    ({ files, syncSaved, set, isAheadOfApplication }) => {
      type StubFlags = Partial<Record<DialogKind, boolean>>
      type ShellFlags = { openExternal?: boolean }
      type UpstreamWindow = Window & {
        __upstreamWorker?: globalThis.Worker
        __upstreamStubbedDialogs?: StubFlags
        __upstreamStubbedShell?: ShellFlags
        __upstreamDialog?: (what: DialogKind, options: unknown) => Promise<unknown>
        __upstreamShell?: (what: string, url: string) => Promise<void>
        __upstreamSaved?: (name: string, base64: string) => Promise<void>
        __upstreamNewDoc?: () => Promise<void>
        aiOffice?: { newDoc(): Promise<void>; setTheme(theme: string): void }
        pdfApi?: {
          consumePending(): Promise<string>
          readFile(path: string): Promise<Uint8Array>
        }
      }
      const host = window as UpstreamWindow
      const nativeOpen = window.open.bind(window)
      window.open = ((url?: string | URL, target?: string, features?: string) => {
        const href = url === undefined ? '' : String(url)
        if (
          host.__upstreamStubbedShell?.openExternal &&
          host.__upstreamShell &&
          /^(?:https?|mailto):/i.test(href) &&
          !href.startsWith(location.origin)
        ) {
          void host.__upstreamShell('openExternal', href)
          return null
        }
        return nativeOpen(url, target, features)
      }) as typeof window.open
      if (location.pathname !== '/home.html')
        host.aiOffice ??= {
          newDoc: () => host.__upstreamNewDoc!(),
          setTheme: (theme) =>
            host.__upstreamWorker!.postMessage({
              type: 'invoke',
              id: -1,
              channel: set,
              args: [{ theme }],
            } satisfies ToWorker),
        }
      const toBase64 = (bytes: Uint8Array): string => {
        const chunks: string[] = []
        for (let i = 0; i < bytes.length; i += 0x8000)
          chunks.push(String.fromCharCode(...bytes.subarray(i, i + 0x8000)))
        return btoa(chunks.join(''))
      }
      /** GenOffice writes some edits of a PDF to the disk at once. The page keeps them until a save. */
      const writeToDisk = async () => {
        const path = await host.pdfApi!.consumePending()
        const bytes = await host.pdfApi!.readFile(path)
        await host.__upstreamSaved!(path.split('/').pop()!, toBase64(new Uint8Array(bytes)))
      }
      window.Worker = class extends Worker {
        constructor(...args: ConstructorParameters<typeof Worker>) {
          super(...args)
          if (!/(?:docs|sheets|slides|pdf)\.worker(?!\.min)/.test(String(args[0]))) return
          const host = window as UpstreamWindow
          host.__upstreamWorker = this
          let pendingSaved: Promise<void> | null = null
          const flushed = new WeakSet<Event>()
          let wasAhead = false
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
            if (data.type === 'event' && data.channel === isAheadOfApplication) {
              if (data.args[0] || wasAhead) void writeToDisk()
              wasAhead = Boolean(data.args[0])
            }
            if (syncSaved && data.type === 'saved' && !('files' in data) && host.__upstreamSaved) {
              event.stopImmediatePropagation()
              const done = (pendingSaved ?? Promise.resolve())
                .then(() => host.__upstreamSaved!(data.name, toBase64(data.bytes)))
                .then(
                  () => ({}),
                  (error: unknown) => ({
                    error: error instanceof Error ? error.message : String(error),
                  }),
                )
                .then((value) => {
                  this.postMessage({ type: 'answer', id: data.id, value } satisfies ToWorker)
                })
                .catch(() => {})
              const tracked = done.finally(() => {
                if (pendingSaved === tracked) pendingSaved = null
              })
              pendingSaved = tracked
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
              data.what === 'external' &&
              host.__upstreamStubbedShell?.openExternal &&
              host.__upstreamShell
            ) {
              event.stopImmediatePropagation()
              const url = (data.options as { url?: string } | undefined)?.url ?? ''
              void host.__upstreamShell('openExternal', url).then(() => {
                this.postMessage({
                  type: 'answer',
                  id: data.id,
                  value: undefined,
                } satisfies ToWorker)
              })
              return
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
    {
      files: settings,
      syncSaved: interceptSaved,
      set: SET,
      isAheadOfApplication: IS_AHEAD_OF_APPLICATION,
    },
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
  if (!/\/(?:docs|sheets|slides|pdf)\.html/.test(page.mainFrame().url())) return undefined
  await page.locator('html[data-opened]').waitFor({ state: 'attached' })
  return page
    .workers()
    .find((worker) => /(?:docs|sheets|slides|pdf)\.worker(?!\.min)/.test(worker.url()))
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

async function syncUserDataSubdirs(page: Page, userDataDir: string, synced: Map<string, number>) {
  const files: { key: string; path: string; name: string; base64: string; mtimeMs: number }[] = []
  for (const sub of ['Templates', 'Themes']) {
    const dir = join(userDataDir, sub)
    if (!existsSync(dir)) continue
    for (const name of readdirSync(dir)) {
      const full = join(dir, name)
      const st = statSync(full)
      if (!st.isFile()) continue
      const key = `${sub}/${name}`
      if (synced.get(key) === st.mtimeMs) continue
      files.push({
        key,
        path: `/home/.app/${key}`,
        name,
        base64: readFileSync(full).toString('base64'),
        mtimeMs: st.mtimeMs,
      })
    }
  }
  if (!files.length) return
  await page.evaluate(async (items) => {
    const worker = (window as unknown as { __upstreamWorker?: globalThis.Worker }).__upstreamWorker
    const decoded = items.map((item) => {
      const binary = atob(item.base64)
      const bytes = new Uint8Array(binary.length)
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
      return { ...item, bytes }
    })
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('clara-office', 1)
      request.onupgradeneeded = () => {
        if (!request.result.objectStoreNames.contains('files'))
          request.result.createObjectStore('files', { keyPath: 'name' })
      }
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    try {
      await new Promise<void>((resolve, reject) => {
        const transaction = db.transaction('files', 'readwrite')
        const store = transaction.objectStore('files')
        for (const { key, bytes } of decoded) store.put({ name: key, bytes })
        transaction.oncomplete = () => resolve()
        transaction.onabort = () => reject(transaction.error)
      })
    } finally {
      db.close()
    }
    if (!worker) return
    for (const item of decoded) {
      worker.postMessage({
        type: 'file',
        path: item.path,
        file: new File([item.bytes], item.name),
      } satisfies ToWorker)
    }
  }, files)
  for (const item of files) synced.set(item.key, item.mtimeMs)
}

function application({
  editor,
  context,
  getPage,
  dialogs,
  shellStubs,
  windowSize,
  tabBar,
  userDataDir,
  proc,
  close,
}: {
  editor: Editor
  context: BrowserContext
  getPage: () => Page
  dialogs: DialogStubs
  shellStubs: ShellStubs
  windowSize: typeof WINDOW
  tabBar: number
  userDataDir: string
  proc: EventEmitter & { pid: number; exitCode: number | null; signalCode: string | null }
  close: () => Promise<void>
}): ElectronApplication {
  const size = { width: windowSize.width, height: windowSize.height }
  let syncedDialogs = ''
  let syncedShell = ''
  const syncedSubdirs = new Map<string, number>()
  const evaluate = async (fn: (electron: unknown, arg: unknown) => unknown, arg: unknown) => {
    const page = getPage()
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
      {
        getContentSize: () => [size.width, size.height],
        setContentSize,
        getBounds: () => ({ x: 0, y: 0, width: size.width, height: size.height }),
        setBounds: ({ width, height }: typeof WINDOW) => setContentSize(width, height),
        webContents: wc,
      },
      'window.',
    )
    const BrowserWindow = throwOnUnknown({ getAllWindows: () => [win] }, 'BrowserWindow.')
    const worker = await openedWorker(page)
    if (worker && (editor === 'docs' || editor === 'slides'))
      await syncUserDataSubdirs(page, userDataDir, syncedSubdirs)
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
    const quit = () => {
      void (async () => {
        const current = getPage()
        const dirty = await current
          .evaluate(() => {
            const event = new Event('beforeunload', { cancelable: true })
            window.dispatchEvent(event)
            return event.defaultPrevented
          })
          .catch(() => false)
        if (dirty) {
          const answer = await dialogs.showMessageBox?.({
            message: 'Do you want to save changes?',
            buttons: ['Save', "Don't Save", 'Cancel'],
            defaultId: 0,
            cancelId: 2,
          })
          if (!answer || answer.response === 2) return
        }
        await close()
      })()
    }
    const electronApp = throwOnUnknown(
      {
        setPath() {},
        getPath: (name: string) =>
          name === 'userData' ? userDataDir : absent(`electron.app.getPath(${name})`),
        quit,
      },
      'electron.app.',
    )
    const dialog = throwOnUnknown(dialogs, 'dialog.')
    const shell = throwOnUnknown(shellStubs, 'shell.')

    const usesClipboard = /\bclipboard\b/.test(fn.toString())
    const clipSnapshot = usesClipboard
      ? await page
          .evaluate(async () => {
            let text = ''
            let html = ''
            let png = ''
            try {
              for (const item of await navigator.clipboard.read()) {
                if (!png && item.types.includes('image/png')) {
                  const bytes = await (await item.getType('image/png')).arrayBuffer()
                  png = btoa(
                    Array.from(new Uint8Array(bytes), (byte) => String.fromCharCode(byte)).join(''),
                  )
                }
                if (!text && item.types.includes('text/plain'))
                  text = await (await item.getType('text/plain')).text()
                if (!html && item.types.includes('text/html'))
                  html = await (await item.getType('text/html')).text()
              }
            } catch {
              try {
                text = await navigator.clipboard.readText()
              } catch {}
            }
            return { text, html, png }
          })
          .catch(() => ({ text: '', html: '', png: '' }))
      : { text: '', html: '', png: '' }

    let pendingClipboardWrite:
      | { kind: 'clear' }
      | { kind: 'write'; text?: string; html?: string; pngBase64?: string }
      | undefined
    const clipboard = throwOnUnknown(
      {
        readText: () => clipSnapshot.text,
        readHTML: () => clipSnapshot.html,
        readImage: () => ({
          isEmpty: () => !clipSnapshot.png,
          toPNG: () => Buffer.from(clipSnapshot.png, 'base64'),
        }),
        writeText: (text: string) => {
          clipSnapshot.text = text
          clipSnapshot.html = ''
          clipSnapshot.png = ''
          pendingClipboardWrite = { kind: 'write', text }
        },
        write: (data: { text?: string; html?: string; image?: ClipboardImage }) => {
          clipSnapshot.text = data.text ?? ''
          clipSnapshot.html = data.html ?? ''
          clipSnapshot.png = data.image?.png.toString('base64') ?? ''
          pendingClipboardWrite = {
            kind: 'write',
            text: data.text,
            html: data.html,
            pngBase64: data.image?.png.toString('base64'),
          }
        },
        writeImage: (image: ClipboardImage) => {
          clipSnapshot.text = ''
          clipSnapshot.html = ''
          clipSnapshot.png = image.png.toString('base64')
          pendingClipboardWrite = { kind: 'write', pngBase64: clipSnapshot.png }
        },
        clear: () => {
          clipSnapshot.text = ''
          clipSnapshot.html = ''
          clipSnapshot.png = ''
          pendingClipboardWrite = { kind: 'clear' }
        },
      },
      'clipboard.',
    )
    const nativeImage = throwOnUnknown(
      {
        createFromBitmap: (
          pixels: Uint8Array,
          { width, height }: { width: number; height: number },
        ): ClipboardImage => ({
          png: encodePngFromBgra(pixels, width, height),
        }),
      },
      'nativeImage.',
    )

    const onlyPrinting = (channel: string) => {
      if (!/^(?:docs|pdf):print/.test(channel)) absent(`electron.ipcMain handler ${channel}`)
    }
    const ipcMain = throwOnUnknown(
      { removeHandler: onlyPrinting, handle: onlyPrinting },
      'electron.ipcMain.',
    )
    const electron = throwOnUnknown(
      editor === 'docs'
        ? {
            BrowserWindow,
            Menu,
            webContents,
            app: electronApp,
            dialog,
            shell,
            clipboard,
            nativeImage,
          }
        : {
            BrowserWindow,
            Menu,
            webContents,
            app: electronApp,
            dialog,
            clipboard,
            ...(editor === 'pdf' ? { ipcMain } : {}),
          },
      'electron.',
    )
    const value = await fn(electron, arg)
    await Promise.all(resizing)
    if (pendingClipboardWrite) {
      const op = pendingClipboardWrite
      await page.evaluate(async (payload) => {
        if (payload.kind === 'clear') {
          await navigator.clipboard.writeText('')
          return
        }
        const items: Record<string, Blob> = {}
        if (payload.text !== undefined)
          items['text/plain'] = new Blob([payload.text], { type: 'text/plain' })
        if (payload.html !== undefined)
          items['text/html'] = new Blob([payload.html], { type: 'text/html' })
        if (payload.pngBase64) {
          const binary = atob(payload.pngBase64)
          const bytes = new Uint8Array(binary.length)
          for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
          items['image/png'] = new Blob([bytes], { type: 'image/png' })
        }
        await navigator.clipboard.write([new ClipboardItem(items)])
      }, op)
    }
    const syncFlag = async (
      prop: '__upstreamStubbedDialogs' | '__upstreamStubbedShell',
      flagValue: Record<string, boolean>,
      prevKey: string,
    ): Promise<string> => {
      const nextKey = JSON.stringify(flagValue)
      if (nextKey === prevKey) return prevKey
      await context.addInitScript(
        ([keyName, stubbed]) => {
          ;(window as unknown as Record<string, unknown>)[keyName] = stubbed
        },
        [prop, flagValue] as const,
      )
      for (const target of context.pages()) {
        await target
          .evaluate(
            ([keyName, stubbed]) => {
              ;(window as unknown as Record<string, unknown>)[keyName] = stubbed
            },
            [prop, flagValue] as const,
          )
          .catch(() => {})
      }
      return nextKey
    }
    syncedDialogs = await syncFlag(
      '__upstreamStubbedDialogs',
      {
        save: Boolean(dialogs.showSaveDialog),
        message: Boolean(dialogs.showMessageBox),
        open: Boolean(dialogs.showOpenDialog),
      },
      syncedDialogs,
    )
    syncedShell = await syncFlag(
      '__upstreamStubbedShell',
      { openExternal: Boolean(shellStubs.openExternal) },
      syncedShell,
    )
    for (const id of chosen)
      await tellWorker(worker!, {
        type: 'send',
        channel: 'application-menu:choose',
        args: [id],
      })
    if (chosen.length)
      await page.evaluate(
        () =>
          new Promise<void>((resolve) => {
            const upstream = (window as unknown as { __upstreamWorker?: globalThis.Worker })
              .__upstreamWorker
            if (!upstream) return resolve()
            const id = -2
            const onMessage = (event: MessageEvent<ToPage>) => {
              if (event.data.type === 'result' && event.data.id === id) {
                upstream.removeEventListener('message', onMessage)
                resolve()
              }
            }
            upstream.addEventListener('message', onMessage)
            upstream.postMessage({
              type: 'invoke',
              id,
              channel: 'application-menu',
              args: [],
            } satisfies ToWorker)
          }),
      )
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
    {
      evaluate,
      windows: () => (editor === 'sheets' ? [getPage()] : context.pages()),
      firstWindow: async () => getPage(),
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

async function waitForDocsSpellReady(page: Page): Promise<void> {
  await page
    .waitForFunction(
      () => {
        if (document.querySelector('.clara-spell-unavailable')) return true
        const modal = document.querySelector<HTMLElement>('.modal')
        if (modal && modal.getBoundingClientRect().height > 0) return true
        const api = (
          window as unknown as {
            desktop?: { spellIsMisspelled?(word: string): boolean }
          }
        ).desktop
        return (
          api?.spellIsMisspelled?.('mispeled') === true ||
          api?.spellIsMisspelled?.('손헤배상') === true
        )
      },
      undefined,
      { timeout: 10_000 },
    )
    .catch(() => {})
}

export async function waitForPageWithUrl(app: ElectronApplication, part: string): Promise<Page> {
  const session = sessions.get(app)
  const editorMatch = /^:\/\/(docs|sheets|slides|pdf)\/$/.exec(part)
  if (editorMatch) {
    const target = editorMatch[1]!
    if (session?.editor === 'docs' && target !== 'docs') absent(`window at ${part}`)
    const page = app.windows()[0]!
    await page.waitForURL(`**/${target}.html?*`)
    if (target === 'docs') await waitForDocsSpellReady(page)
    return page
  }
  if (part === 'shell/out' && session && session.editor !== 'docs') {
    const title = await session.page.evaluate(() => document.documentElement.dataset.tabTitle ?? '')
    const shell = (session.shellPage ??= await session.context.newPage())
    session.syntheticPages.add(shell)
    await shell.setContent(`<span class="tab-title"></span>`)
    await shell.locator('.tab-title').evaluate((el, text) => {
      el.textContent = text
    }, title)
    return shell
  }
  return absent(`window at ${part}`)
}
