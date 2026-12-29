import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { createServer, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { basename, extname, join } from 'node:path'
import { once } from 'node:events'
import { setTimeout as sleep } from 'node:timers/promises'
import {
  _electron,
  chromium,
  type Browser,
  type BrowserContext,
  type ElectronApplication,
  type Page,
} from '@playwright/test'
import { unzipSync } from 'fflate'
import { repository } from '../../sides.ts'
import { startScreencast, type MenuEntryInfo, type NativeEvent } from '../harness.ts'
import type { SheetsParityFixtures } from './fixtures.ts'
import type {
  OutputFileObservation,
  SheetsContextId,
  SheetsNativeFileKind,
  SheetsStateSnapshot,
  SheetsWorkbookModel,
} from './types.ts'

export { startScreencast, type MenuEntryInfo, type NativeEvent }

const START_SCRIPT = join(import.meta.dirname, '..', 'desktop-command-start.cjs')
const WINDOW = { width: 1280, height: 720 }
const READY_DEADLINE = 25_000
const SAVE_DEADLINE = 15_000

export interface SheetsParitySession {
  side: 'desktop' | 'browser'
  version: string
  page: Page
  resetTo(fixtureKey: 'main' | 'surgical'): Promise<void>
  runShellCommand(command: string): Promise<void>
  runUniverCommand(id: string, params?: Record<string, unknown>): Promise<boolean>
  sendMenuAction(action: string): Promise<void>
  readMenuEntries(): Promise<MenuEntryInfo[]>
  queueNativeFile(kind: SheetsNativeFileKind): Promise<string>
  saveWorkbookBytes(): Promise<Buffer>
  drainSideEffects(): Promise<{
    nativeEvents: NativeEvent[]
    browserAlerts: string[]
    sideEffects: string[]
    outputFile?: OutputFileObservation
    consoleErrors: string[]
  }>
  close(): Promise<void>
}

interface StaticServer {
  origin: string
  close(): void
}

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.wasm': 'application/wasm',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.otf': 'font/otf',
  '.ttf': 'font/ttf',
  '.gz': 'application/gzip',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
}

async function startSheetsFixtureServer(
  dist: string,
  fixtures: SheetsParityFixtures,
): Promise<StaticServer> {
  const fixtureMap: Record<string, string> = {
    '/fixtures/main.xlsx': fixtures.mainXlsx,
    '/fixtures/surgical.xlsx': fixtures.surgicalXlsx,
    '/fixtures/merge-source.xlsx': fixtures.mergeSourceXlsx,
  }
  const server: Server = createServer((req, res) => {
    const pathname = new URL(req.url!, 'http://localhost').pathname
    const file = fixtureMap[pathname] ?? join(dist, pathname.replace(/^\/+/, ''))
    if (!existsSync(file) || statSync(file).isDirectory()) {
      res.writeHead(404).end('not found')
      return
    }
    const ext = extname(file).toLowerCase()
    res.writeHead(200, { 'content-type': MIME[ext] ?? 'application/octet-stream' })
    res.end(readFileSync(file))
  })
  await new Promise<void>((resolveListen) => server.listen(0, '127.0.0.1', resolveListen))
  const address = server.address() as { port: number }
  return {
    origin: `http://127.0.0.1:${address.port}`,
    close: () => server.close(),
  }
}

function summarizeOutputFile(filePath: string): OutputFileObservation | undefined {
  if (!existsSync(filePath)) return undefined
  const bytes = readFileSync(filePath)
  const ext = extname(filePath).toLowerCase()
  const obs: OutputFileObservation = {
    name: basename(filePath),
    ext,
    bytes: bytes.length,
  }
  if (ext === '.xlsx') {
    try {
      obs.zipParts = Object.keys(unzipSync(bytes))
        .filter((k) => !k.endsWith('/'))
        .sort()
    } catch {}
  } else if (ext === '.csv' || ext === '.txt') {
    obs.textHead = bytes.toString('utf8').slice(0, 300)
  } else if (ext === '.pdf') {
    obs.textHead = bytes.subarray(0, 8).toString('utf8')
  }
  return obs
}

function resolveFixtureForNative(
  kind: SheetsNativeFileKind,
  fixtures: SheetsParityFixtures,
  outDir: string,
  seq: number,
): { filePaths: string[]; isSave: boolean } {
  switch (kind) {
    case 'xlsx':
      return { filePaths: [fixtures.mergeSourceXlsx], isSave: false }
    case 'xlsx-merge':
      return { filePaths: [fixtures.mergeSourceXlsx], isSave: false }
    case 'csv':
      return { filePaths: [fixtures.importCsv], isSave: false }
    case 'image':
      return { filePaths: [fixtures.samplePng], isSave: false }
    case 'save-xlsx':
      return { filePaths: [join(outDir, `out-${seq}.xlsx`)], isSave: true }
    case 'save-pdf':
      return { filePaths: [join(outDir, `out-${seq}.pdf`)], isSave: true }
    case 'save-csv':
      return { filePaths: [join(outDir, `out-${seq}.csv`)], isSave: true }
  }
}

export async function waitForFormulasSettled(page: Page, timeout = 2500): Promise<void> {
  await page
    .waitForFunction(
      () => {
        const api = (
          window as {
            __genofficeDebug?: {
              univerAPI?: {
                getActiveWorkbook(): {
                  getSheets(): Array<{
                    getSheet(): {
                      getCellMatrix(): {
                        getMatrix(): Record<
                          string,
                          Record<string, { v?: unknown; f?: string | null } | undefined>
                        >
                      }
                    }
                  }>
                } | null
              }
            }
          }
        ).__genofficeDebug?.univerAPI
        const wb = api?.getActiveWorkbook()
        if (!wb) return false
        for (const sh of wb.getSheets()) {
          const matrix = sh.getSheet().getCellMatrix?.().getMatrix() ?? {}
          for (const row of Object.values(matrix)) {
            if (!row) continue
            for (const cell of Object.values(row)) {
              if (cell?.f && (cell.v === null || cell.v === undefined)) return false
            }
          }
        }
        return true
      },
      undefined,
      { timeout },
    )
    .catch(() => {})
}

async function waitForSheetsWorkbookReady(
  page: Page,
  requireFreshDebug = false,
  timeout = READY_DEADLINE,
): Promise<void> {
  await page.waitForSelector('canvas[id^=univer-sheet-main-canvas]', { timeout })
  await page.waitForFunction(
    (fresh) => {
      if (document.querySelector('[aria-busy="true"]')) return false
      const win = window as {
        __genofficeDebug?: {
          univerAPI?: {
            getActiveWorkbook(): { getId(): string; getSheets(): unknown[] } | null
          }
        }
        __parityPrevDebug?: unknown
      }
      if (fresh && win.__genofficeDebug === win.__parityPrevDebug) return false
      const wb = win.__genofficeDebug?.univerAPI?.getActiveWorkbook()
      if (!wb || wb.getSheets().length === 0) return false
      return true
    },
    requireFreshDebug,
    { timeout },
  )
  await waitForFormulasSettled(page, 3000)
  await page.waitForTimeout(300)
}

export async function launchSheetsDesktopSession(
  checkout: string,
  fixtures: SheetsParityFixtures,
): Promise<SheetsParitySession> {
  const userData = mkdtempSync(join(tmpdir(), 'parity-sheets-desktop-'))
  const outDir = join(userData, 'out')
  mkdirSync(outDir, { recursive: true })
  writeFileSync(join(userData, 'app-settings.json'), JSON.stringify({ showAiSidebar: false }))

  const { ELECTRON_RUN_AS_NODE: _, ...env } = process.env
  const app: ElectronApplication = await _electron.launch({
    executablePath: join(
      checkout,
      'node_modules/electron/dist',
      readFileSync(join(checkout, 'node_modules/electron/path.txt'), 'utf8').trim(),
    ),
    args: [
      '-r',
      START_SCRIPT,
      join(checkout, 'apps/sheets'),
      '--proxy-server=127.0.0.1:9',
      '--force-color-profile=srgb',
      '--lang=en-US',
    ],
    env: {
      ...env,
      LANG: 'en_US.UTF-8',
      LC_ALL: 'en_US.UTF-8',
      AI_OFFICE_USER_DATA: userData,
      GENOFFICE_USER_DATA: userData,
      GENOFFICE_LANG: 'en',
      GENOFFICE_E2E: '1',
      GENOFFICE_DEBUG_HOOKS: '1',
      COMPARE_COMMANDS_START: JSON.stringify(WINDOW),
    },
  })

  const page = await app.firstWindow()
  page.setDefaultTimeout(4000)
  await page.waitForSelector('canvas[id^=univer-sheet-main-canvas]', { timeout: READY_DEADLINE })
  await page.waitForFunction(
    () => {
      const ready = (window as { __genofficeSpareViewReady?: () => boolean })
        .__genofficeSpareViewReady
      return ready ? ready() : Boolean((window as { __genofficeDebug?: unknown }).__genofficeDebug)
    },
    undefined,
    { timeout: READY_DEADLINE },
  )
  await sleep(1000)

  const alerts: string[] = []
  const consoleErrors: string[] = []
  const desktopFileChooserQueue: string[] = []
  const desktopFileChooserEvents: NativeEvent[] = []
  let expectedSavePath: string | null = null
  let currentFilePath = ''
  let currentFileMtime = 0
  let seq = 0

  page.on('dialog', (d) => {
    alerts.push(`${d.type()}: ${d.message()}`)
    void d.accept().catch(() => {})
  })
  page.on('filechooser', (chooser) => {
    const next = desktopFileChooserQueue.shift()
    desktopFileChooserEvents.push({
      kind: 'native-open',
      title: 'Open',
      returned: next || null,
    })
    if (next) void chooser.setFiles(next).catch(() => {})
  })
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text())
  })
  page.on('pageerror', (err) => {
    consoleErrors.push(`pageerror: ${err.message}`)
  })

  const version = await page.evaluate(
    () => `Electron, Chromium ${/Chrome\/(\S+)/.exec(navigator.userAgent)?.[1] ?? 'unknown'}`,
  )

  const openCopy = async (fixtureKey: 'main' | 'surgical') => {
    const src = fixtureKey === 'main' ? fixtures.mainXlsx : fixtures.surgicalXlsx
    const target = join(userData, `reset-${++seq}-${fixtureKey}.xlsx`)
    copyFileSync(src, target)
    currentFilePath = target
    currentFileMtime = statSync(target).mtimeMs
    expectedSavePath = null

    await page.evaluate(() => {
      const win = window as { __genofficeDebug?: unknown; __parityPrevDebug?: unknown }
      win.__parityPrevDebug = win.__genofficeDebug
    })

    await app.evaluate((_el, nextPath) => {
      const s = (
        globalThis as {
          __compareDesktopState?: {
            openQueue: string[]
            saveQueue: string[]
            events: NativeEvent[]
            extraWindows: Electron.BrowserWindow[]
            messageResponse: number | ((opts: { buttons?: string[] }) => number)
          }
        }
      ).__compareDesktopState
      if (!s) return
      s.openQueue = [nextPath]
      s.saveQueue = []
      s.events = []
      for (const w of s.extraWindows.splice(0)) {
        if (!w.isDestroyed()) w.destroy()
      }
      s.messageResponse = (opts) => {
        const buttons = opts.buttons || []
        const dontSave = buttons.findIndex((b) => /don't save|discard|without saving/i.test(b))
        return dontSave >= 0 ? dontSave : 0
      }
    }, target)

    // Clean up floating React panels, modals, view modes, and collapsed ribbon from previous test
    await page.keyboard.press('Escape').catch(() => {})
    await page
      .evaluate(() => {
        localStorage.clear()
        for (const closeBtn of document.querySelectorAll<HTMLButtonElement>(
          '.watch-window .watch-close, .tool-window button[aria-label*="Close"], .tool-window .modal-actions button, .chart-format-pane button, .find-replace-panel button[aria-label*="Close"], .threaded-comments-pane button[aria-label*="Close"], .note-pictures-pane button[aria-label*="Close"], .pivot-fields-pane button[aria-label*="Close"]',
        )) {
          if (
            closeBtn.textContent?.trim() === '✕' ||
            /^close$/i.test(closeBtn.textContent?.trim() || '') ||
            /close/i.test(closeBtn.getAttribute('aria-label') || '')
          ) {
            closeBtn.click()
          }
        }
        const api = (
          window as {
            __genofficeDebug?: {
              univerAPI?: { executeCommand(id: string, params?: unknown): Promise<boolean> }
            }
          }
        ).__genofficeDebug?.univerAPI
        if (document.querySelector('.page-layout-view, .page-break-preview')) {
          void api?.executeCommand('genoffice.ctx.shell-command', { command: 'view-normal' })
        }
        if (document.getElementById('univer-container')?.classList.contains('formula-bar-hidden')) {
          void api?.executeCommand('genoffice.ctx.shell-command', { command: 'toggle-formula-bar' })
        }
        const autoSaveToggle = document.querySelector<HTMLElement>('label.autosave-toggle.on')
        if (autoSaveToggle) autoSaveToggle.click()
      })
      .catch(() => {})
    if ((await page.locator('.page-layout-view, .page-break-preview').count()) > 0) {
      await page
        .locator('.page-layout-view, .page-break-preview')
        .first()
        .waitFor({ state: 'hidden', timeout: 2500 })
        .catch(() => {})
      await page.waitForTimeout(150)
    }
    const needsExpandOrHome = await page
      .evaluate(() => {
        const header = document.querySelector<HTMLElement>('header.excel-header')
        const collapsed = Boolean(header?.className.includes('collapsed'))
        const homeTab = [
          ...document.querySelectorAll<HTMLButtonElement>('.ribbon-tabs > button:not(.qa-btn)'),
        ].find((el) => /^Home$/i.test(el.textContent?.trim() ?? ''))
        return collapsed || Boolean(homeTab && !homeTab.classList.contains('active'))
      })
      .catch(() => false)
    if (needsExpandOrHome) {
      const homeTab = page
        .locator('.ribbon-tabs > button:not(.qa-btn)')
        .filter({ hasText: /^Home$/i })
        .first()
      if ((await homeTab.count()) > 0) {
        await homeTab.click().catch(() => {})
      }
    }
    desktopFileChooserQueue.length = 0
    desktopFileChooserEvents.length = 0
    await app.evaluate(({ Menu }) => {
      const find = (items: Electron.MenuItem[]): Electron.MenuItem | undefined => {
        for (const item of items) {
          if (item.accelerator === 'CmdOrCtrl+O') return item
          const nested = item.submenu && find(item.submenu.items)
          if (nested) return nested
        }
        return undefined
      }
      find(Menu.getApplicationMenu()?.items ?? [])?.click()
    })

    await waitForSheetsWorkbookReady(page, true)
    await app.evaluate(() => {
      const s = (
        globalThis as {
          __compareDesktopState?: { events: NativeEvent[]; messageResponse: number }
        }
      ).__compareDesktopState
      if (s) {
        s.events = []
        s.messageResponse = 0
      }
    })
    alerts.length = 0
    consoleErrors.length = 0
  }

  await openCopy('main')

  return {
    side: 'desktop',
    version,
    page,
    resetTo: openCopy,
    async runShellCommand(command) {
      await page.evaluate((cmd) => {
        const api = (
          window as {
            __genofficeDebug?: {
              univerAPI?: { executeCommand(id: string, params?: unknown): Promise<boolean> }
            }
          }
        ).__genofficeDebug?.univerAPI
        void api?.executeCommand('genoffice.ctx.shell-command', { command: cmd })
      }, command)
    },
    async runUniverCommand(id, params) {
      return page.evaluate(
        ([cmdId, cmdParams]) => {
          const api = (
            window as {
              __genofficeDebug?: {
                univerAPI?: { executeCommand(id: string, params?: unknown): Promise<boolean> }
              }
            }
          ).__genofficeDebug?.univerAPI
          if (!api) return false
          return api.executeCommand(cmdId, cmdParams)
        },
        [id, params] as const,
      )
    },
    async sendMenuAction(action) {
      await app.evaluate(({ BrowserWindow }, act) => {
        const win = BrowserWindow.getAllWindows()[0]
        win?.webContents.send('menu:action', act)
      }, action)
    },
    async readMenuEntries() {
      return app.evaluate(({ Menu }) => {
        const out: MenuEntryInfo[] = []
        const walk = (items: Electron.MenuItem[], prefix = '') => {
          for (const item of items) {
            if (!item.visible || item.type === 'separator') continue
            const pathLabel = prefix ? `${prefix} > ${item.label}` : item.label
            if (item.submenu) {
              walk(item.submenu.items, pathLabel)
            } else {
              out.push({
                id: item.id || item.role || '',
                label: pathLabel,
                enabled: item.enabled,
                ...(item.type === 'checkbox' || item.type === 'radio'
                  ? { checked: item.checked }
                  : {}),
              })
            }
          }
        }
        walk(Menu.getApplicationMenu()?.items ?? [])
        return out
      })
    },
    async queueNativeFile(kind) {
      const resolved = resolveFixtureForNative(kind, fixtures, outDir, ++seq)
      if (resolved.isSave) expectedSavePath = resolved.filePaths[0]!
      if (kind === 'image' || kind === 'csv') {
        desktopFileChooserQueue.push(...resolved.filePaths)
      }
      await app.evaluate(
        (_electron, [isSave, filePaths, isCsvSave]) => {
          const s = (
            globalThis as {
              __compareDesktopState?: {
                openQueue: string[]
                saveQueue: string[]
                messageResponse: number | ((opts: { buttons?: string[] }) => number)
              }
            }
          ).__compareDesktopState
          if (!s) return
          for (const filePath of filePaths) {
            if (isSave) s.saveQueue.push(filePath)
            else s.openQueue.push(filePath)
          }
          if (isCsvSave) {
            s.messageResponse = (opts) => {
              const buttons = opts.buttons || []
              const idx = buttons.findIndex((b) => /continue|csv|export|save as csv/i.test(b))
              return idx >= 0 ? idx : 1
            }
          }
        },
        [resolved.isSave, resolved.filePaths, kind === 'save-csv'] as const,
      )
      return resolved.filePaths[0]!
    },
    async saveWorkbookBytes() {
      const mtimeBefore = statSync(currentFilePath).mtimeMs
      await app.evaluate(({ BrowserWindow }) => {
        BrowserWindow.getAllWindows()[0]?.webContents.send('menu:action', 'save')
      })
      const deadline = Date.now() + SAVE_DEADLINE
      while (statSync(currentFilePath).mtimeMs === mtimeBefore) {
        if (Date.now() > deadline) throw new Error('desktop sheets save timed out')
        await sleep(25)
      }
      await page.waitForTimeout(400)
      currentFileMtime = statSync(currentFilePath).mtimeMs
      return readFileSync(currentFilePath)
    },
    async drainSideEffects() {
      const nativeEvents = await app.evaluate(() => {
        const s = (globalThis as { __compareDesktopState?: { events: NativeEvent[] } })
          .__compareDesktopState
        if (!s) return []
        return s.events.splice(0)
      })
      const sideEffects: string[] = []
      for (const ev of nativeEvents) {
        if (ev.kind === 'new-window') sideEffects.push('opened-new-window')
        if (ev.kind === 'print') sideEffects.push('called-print')
        if (ev.kind === 'print-to-pdf') sideEffects.push('called-print-to-pdf')
      }
      let outputFile = expectedSavePath ? summarizeOutputFile(expectedSavePath) : undefined
      if (!outputFile && currentFilePath && existsSync(currentFilePath)) {
        const mtime = statSync(currentFilePath).mtimeMs
        if (mtime !== currentFileMtime) {
          currentFileMtime = mtime
          outputFile = summarizeOutputFile(currentFilePath)
        }
      }
      return {
        nativeEvents: [...nativeEvents, ...desktopFileChooserEvents.splice(0)],
        browserAlerts: alerts.splice(0),
        sideEffects,
        outputFile,
        consoleErrors: consoleErrors.splice(0),
      }
    },
    async close() {
      const proc = app.process()
      if (proc.signalCode === null && proc.exitCode === null) {
        const exited = once(proc, 'exit')
        proc.kill('SIGKILL')
        await exited
      }
      rmSync(userData, { recursive: true, force: true, maxRetries: 5 })
    },
  }
}

export async function launchSheetsBrowserSession(
  dist: string,
  fixtures: SheetsParityFixtures,
): Promise<SheetsParitySession> {
  const server = await startSheetsFixtureServer(dist, fixtures)
  const outDir = mkdtempSync(join(tmpdir(), 'parity-sheets-browser-'))
  const chrome: Browser = await chromium.launch({
    channel: process.env.BROWSER_CHANNEL,
    headless: false,
    args: [
      `--window-size=${WINDOW.width},${WINDOW.height + 100}`,
      '--force-color-profile=srgb',
      '--lang=en-US',
    ],
  })
  const context: BrowserContext = await chrome.newContext({
    viewport: WINDOW,
    locale: 'en-US',
    acceptDownloads: true,
    permissions: ['clipboard-read', 'clipboard-write'],
  })
  await context.addInitScript(() => {
    ;(window as { __genofficeDebugHooks?: boolean }).__genofficeDebugHooks = true
    const events: string[] = []
    ;(window as { __parityBrowserEvents?: string[] }).__parityBrowserEvents = events
    window.print = () => {
      events.push('called-print')
    }
    const origPrint = HTMLIFrameElement.prototype
    const origContentWindow = Object.getOwnPropertyDescriptor(origPrint, 'contentWindow')
    if (origContentWindow?.get) {
      Object.defineProperty(origPrint, 'contentWindow', {
        get() {
          const win = origContentWindow.get!.call(this) as Window | null
          if (win && !(win as { __parityPrintHooked?: boolean }).__parityPrintHooked) {
            try {
              ;(win as { __parityPrintHooked?: boolean }).__parityPrintHooked = true
              win.print = () => {
                events.push('called-print')
              }
            } catch {}
          }
          return win
        },
      })
    }
  })

  const page = await context.newPage()
  page.setDefaultTimeout(4000)
  const alerts: string[] = []
  const consoleErrors: string[] = []
  const sideEffects: string[] = []
  const browserNativeEvents: NativeEvent[] = []
  const openQueue: string[] = []
  const pendingDownloads: Promise<void>[] = []
  let lastDownload: OutputFileObservation | undefined
  let seq = 0

  page.on('dialog', (d) => {
    alerts.push(`${d.type()}: ${d.message()}`)
    void d.accept().catch(() => {})
  })
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text())
  })
  page.on('pageerror', (err) => {
    consoleErrors.push(`pageerror: ${err.message}`)
  })
  page.on('filechooser', (chooser) => {
    const next = openQueue.shift()
    browserNativeEvents.push({
      kind: 'native-open',
      title: 'Open',
      returned: next || null,
    })
    if (next) void chooser.setFiles(next).catch(() => {})
  })
  page.on('download', (download) => {
    const task = (async () => {
      try {
        const dest = join(outDir, `${++seq}-${download.suggestedFilename()}`)
        await download.saveAs(dest)
        lastDownload = summarizeOutputFile(dest)
        sideEffects.push(`download:${download.suggestedFilename()}`)
      } catch {}
    })()
    pendingDownloads.push(task)
  })
  context.on('page', (popup) => {
    if (popup !== page) {
      sideEffects.push('opened-new-window')
      setTimeout(() => void popup.close().catch(() => {}), 800)
    }
  })

  const openFixture = async (fixtureKey: 'main' | 'surgical') => {
    openQueue.length = 0
    alerts.length = 0
    consoleErrors.length = 0
    sideEffects.length = 0
    browserNativeEvents.length = 0
    lastDownload = undefined
    await page.evaluate(() => localStorage.clear()).catch(() => {})
    const url = `${server.origin}/sheets.html?lang=en&file=${encodeURIComponent(`/fixtures/${fixtureKey}.xlsx`)}`
    await page.goto(url, { waitUntil: 'domcontentloaded' })
    await waitForSheetsWorkbookReady(page)
  }

  await openFixture('main')
  const version = `Chromium ${chrome.version()}`

  return {
    side: 'browser',
    version,
    page,
    resetTo: openFixture,
    async runShellCommand(command) {
      await page.evaluate((cmd) => {
        const api = (
          window as {
            __genofficeDebug?: {
              univerAPI?: { executeCommand(id: string, params?: unknown): Promise<boolean> }
            }
          }
        ).__genofficeDebug?.univerAPI
        void api?.executeCommand('genoffice.ctx.shell-command', { command: cmd })
      }, command)
    },
    async runUniverCommand(id, params) {
      return page.evaluate(
        ([cmdId, cmdParams]) => {
          const api = (
            window as {
              __genofficeDebug?: {
                univerAPI?: { executeCommand(id: string, params?: unknown): Promise<boolean> }
              }
            }
          ).__genofficeDebug?.univerAPI
          if (!api) return false
          return api.executeCommand(cmdId, cmdParams)
        },
        [id, params] as const,
      )
    },
    async sendMenuAction(action) {
      const worker = page.workers().find((w) => w.url().includes('/sheets.worker'))
      if (!worker) throw new Error('sheets.worker not found')
      await worker.evaluate(
        (act) => postMessage({ type: 'event', channel: 'menu:action', args: [act] }),
        action,
      )
    },
    async readMenuEntries() {
      const btn = page.locator('[data-application-menu], button[aria-label="Menu"]').first()
      if ((await btn.count()) === 0) return []
      await btn.click()
      await page.waitForTimeout(80)
      const out: MenuEntryInfo[] = []
      const topItems = await page
        .locator('.co-menu')
        .first()
        .locator('button[role="menuitem"]')
        .all()
      for (const top of topItems) {
        const topLabel = (await top.locator('span').first().innerText()).trim()
        await top.click()
        await page.waitForTimeout(60)
        const subMenus = page.locator('.co-menu')
        if ((await subMenus.count()) >= 2) {
          const items = await subMenus.nth(1).locator('button').all()
          for (const it of items) {
            const label = (await it.locator('span').first().innerText()).trim()
            const enabled = (await it.getAttribute('aria-disabled')) !== 'true'
            const checkedAttr = await it.getAttribute('aria-checked')
            out.push({
              id: '',
              label: `${topLabel} > ${label}`,
              enabled,
              ...(checkedAttr !== null ? { checked: checkedAttr === 'true' } : {}),
            })
          }
        }
      }
      await page.keyboard.press('Escape')
      await page.waitForTimeout(60)
      return out
    },
    async queueNativeFile(kind) {
      const resolved = resolveFixtureForNative(kind, fixtures, outDir, ++seq)
      if (!resolved.isSave) openQueue.push(...resolved.filePaths)
      return resolved.filePaths[0]!
    },
    async saveWorkbookBytes() {
      const downloadPromise = page.waitForEvent('download', { timeout: SAVE_DEADLINE })
      const worker = page.workers().find((w) => w.url().includes('/sheets.worker'))
      if (!worker) throw new Error('sheets.worker not found')
      await worker.evaluate(() =>
        postMessage({ type: 'event', channel: 'menu:action', args: ['save'] }),
      )
      const download = await downloadPromise
      const dest = join(outDir, `saved-${++seq}-${download.suggestedFilename()}`)
      await download.saveAs(dest)
      await page.waitForTimeout(300)
      return readFileSync(dest)
    },
    async drainSideEffects() {
      if (pendingDownloads.length > 0) {
        await Promise.allSettled(pendingDownloads.splice(0))
      }
      const browserEvents = await page
        .evaluate(() => {
          const evs = (window as { __parityBrowserEvents?: string[] }).__parityBrowserEvents ?? []
          return evs.splice(0)
        })
        .catch(() => [] as string[])
      const fx = [...sideEffects.splice(0), ...browserEvents]
      const out = lastDownload
      lastDownload = undefined
      return {
        nativeEvents: browserNativeEvents.splice(0),
        browserAlerts: alerts.splice(0),
        sideEffects: fx,
        outputFile: out,
        consoleErrors: consoleErrors.splice(0),
      }
    },
    async close() {
      await chrome.close()
      server.close()
      rmSync(outDir, { recursive: true, force: true, maxRetries: 5 })
    },
  }
}

export async function captureSheetsSnapshot(page: Page): Promise<SheetsStateSnapshot> {
  return page.evaluate(() => {
    const colName = (col: number): string => {
      let letters = ''
      let n = col
      while (n >= 0) {
        letters = String.fromCharCode(65 + (n % 26)) + letters
        n = Math.floor(n / 26) - 1
      }
      return letters
    }

    const debug = (
      window as {
        __genofficeDebug?: {
          univerAPI?: {
            getActiveWorkbook(): {
              getActiveSheet(): {
                getSheetName(): string
                getSheetId(): string
                getActiveRange(): {
                  getA1Notation?(): string
                  getRow(): number
                  getColumn(): number
                  getHeight(): number
                  getWidth(): number
                } | null
              } | null
              getSheets(): Array<{
                getSheetName(): string
                getSheetId(): string
                getZoom?(): number
                getFilter?(): { getFilteredOutRows?(): number[] } | null
                getNotes?(): Array<{ row: number; col: number; show?: boolean }>
                getConditionalFormattingRules?(): unknown[]
                getScrollState?(): {
                  sheetViewStartRow?: number
                  sheetViewStartColumn?: number
                } | null
                getSheet(): {
                  getConfig(): {
                    hidden?: number
                    tabColor?: string
                    showGridlines?: number
                    rowHeader?: { hidden?: number }
                    columnHeader?: { hidden?: number }
                    freeze?: {
                      xSplit?: number
                      ySplit?: number
                      startRow?: number
                      startColumn?: number
                    }
                    mergeData?: Array<{
                      startRow: number
                      endRow: number
                      startColumn: number
                      endColumn: number
                    }>
                    rowData?: Record<string, { h?: number; hd?: number }>
                    columnData?: Record<string, { w?: number; hd?: number }>
                  }
                  getRowCount(): number
                  getColumnCount(): number
                  getCellMatrix(): {
                    getMatrix(): Record<
                      string,
                      Record<
                        string,
                        | {
                            v?: string | number | boolean | null
                            f?: string | null
                            p?: {
                              body?: {
                                dataStream?: string
                                textRuns?: Array<{ st: number; ed: number; ts?: unknown }>
                              }
                            } | null
                            s?: unknown
                          }
                        | undefined
                      >
                    >
                  }
                  getComposedCellStyle?(r: number, c: number): Record<string, unknown> | undefined
                }
              }>
              getDefinedNames?(): Array<{
                getName(): string
                getFormulaOrRefString(): string
                getLocalSheetId(): string | undefined
              }>
            } | null
          }
        }
      }
    ).__genofficeDebug

    const wb = debug?.univerAPI?.getActiveWorkbook() ?? null
    let workbookModel: SheetsWorkbookModel | null = null
    let activeCell = ''
    let selectionRange = ''

    if (wb) {
      const activeSheet = wb.getActiveSheet()
      const range = activeSheet?.getActiveRange()
      if (range) {
        activeCell = `${colName(range.getColumn())}${range.getRow() + 1}`
        const endCol = range.getColumn() + Math.max(0, range.getWidth() - 1)
        const endRow = range.getRow() + Math.max(0, range.getHeight() - 1)
        selectionRange =
          endCol === range.getColumn() && endRow === range.getRow()
            ? activeCell
            : `${activeCell}:${colName(endCol)}${endRow + 1}`
      }
      const sheets = wb.getSheets().map((sh) => {
        const raw = sh.getSheet()
        const cfg = raw.getConfig() ?? {}
        const matrix = raw.getCellMatrix?.().getMatrix() ?? {}
        const cells: Record<
          string,
          {
            v: string | number | boolean | null
            f: string | null
            p?: string | null
            s: Record<string, unknown> | null
          }
        > = {}
        const rows = Object.keys(matrix)
          .map(Number)
          .sort((a, b) => a - b)
        for (const r of rows) {
          const rowObj = matrix[r]
          if (!rowObj) continue
          const cols = Object.keys(rowObj)
            .map(Number)
            .sort((a, b) => a - b)
          for (const c of cols) {
            const cell = rowObj[c]
            if (!cell) continue
            const style = raw.getComposedCellStyle?.(r, c)
            const compactStyle =
              style && Object.keys(style).length > 0
                ? {
                    ...(style.bl ? { bl: style.bl } : {}),
                    ...(style.it ? { it: style.it } : {}),
                    ...(style.ul ? { ul: style.ul } : {}),
                    ...(style.st ? { st: style.st } : {}),
                    ...(style.va ? { va: style.va } : {}),
                    ...(style.ff ? { ff: style.ff } : {}),
                    ...(style.fs ? { fs: style.fs } : {}),
                    ...(style.cl ? { cl: style.cl } : {}),
                    ...(style.bg ? { bg: style.bg } : {}),
                    ...(style.ht ? { ht: style.ht } : {}),
                    ...(style.vt ? { vt: style.vt } : {}),
                    ...(style.tb ? { tb: style.tb } : {}),
                    ...(style.n ? { n: style.n } : {}),
                    ...(style.bd ? { bd: style.bd } : {}),
                    ...(style.tr ? { tr: style.tr } : {}),
                    ...(style.pd ? { pd: style.pd } : {}),
                  }
                : null
            const richText = cell.p?.body
              ? JSON.stringify({
                  s: cell.p.body.dataStream ?? '',
                  r: (cell.p.body.textRuns ?? []).map((run) => ({
                    st: run.st,
                    ed: run.ed,
                    ts: run.ts ?? null,
                  })),
                })
              : null
            if (
              cell.v == null &&
              !cell.f &&
              !richText &&
              (!compactStyle || Object.keys(compactStyle).length === 0)
            ) {
              continue
            }
            cells[`${colName(c)}${r + 1}`] = {
              v: cell.v ?? null,
              f: cell.f ?? null,
              ...(richText ? { p: richText } : {}),
              s: compactStyle && Object.keys(compactStyle).length > 0 ? compactStyle : null,
            }
          }
        }
        const rowHeights: Record<string, number> = {}
        const hiddenRows: number[] = []
        for (const [k, v] of Object.entries(cfg.rowData ?? {})) {
          if (v?.h !== undefined) rowHeights[k] = Math.round(v.h)
          if (v?.hd === 1) hiddenRows.push(Number(k))
        }
        const colWidths: Record<string, number> = {}
        const hiddenCols: number[] = []
        for (const [k, v] of Object.entries(cfg.columnData ?? {})) {
          if (v?.w !== undefined) colWidths[k] = Math.round(v.w)
          if (v?.hd === 1) hiddenCols.push(Number(k))
        }
        const merges = (cfg.mergeData ?? [])
          .map(
            (m) =>
              `${colName(m.startColumn)}${m.startRow + 1}:${colName(m.endColumn)}${m.endRow + 1}`,
          )
          .sort()
        const filteredOutRows = [...(sh.getFilter?.()?.getFilteredOutRows?.() ?? [])].sort(
          (a, b) => a - b,
        )
        const shownNotes = [...(sh.getNotes?.() ?? [])]
          .filter((n) => n.show)
          .map((n) => `${colName(n.col)}${n.row + 1}`)
          .sort()
        const cfRuleCount = (sh.getConditionalFormattingRules?.() ?? []).length
        return {
          name: sh.getSheetName(),
          hidden: cfg.hidden === 1,
          tabColor: cfg.tabColor ?? null,
          zoom: Math.round((sh.getZoom?.() ?? 1) * 100) / 100,
          gridlines: cfg.showGridlines !== 0,
          rowHeaderHidden: cfg.rowHeader?.hidden === 1,
          colHeaderHidden: cfg.columnHeader?.hidden === 1,
          freeze: {
            xSplit: cfg.freeze?.xSplit ?? 0,
            ySplit: cfg.freeze?.ySplit ?? 0,
            startRow: cfg.freeze?.startRow ?? 0,
            startColumn: cfg.freeze?.startColumn ?? 0,
          },
          merges,
          rowCount: raw.getRowCount(),
          colCount: raw.getColumnCount(),
          rowHeights,
          colWidths,
          hiddenRows: hiddenRows.sort((a, b) => a - b),
          hiddenCols: hiddenCols.sort((a, b) => a - b),
          filteredOutRows,
          shownNotes,
          cfRuleCount,
          cells,
        }
      })
      const definedNames = (wb.getDefinedNames?.() ?? [])
        .map((dn) => ({
          name: dn.getName(),
          formula: dn.getFormulaOrRefString(),
          localSheetId: dn.getLocalSheetId() ?? 'AllDefaultWorkbook',
        }))
        .sort((a, b) => a.name.localeCompare(b.name))
      workbookModel = {
        activeSheet: activeSheet?.getSheetName() ?? '',
        sheets,
        definedNames,
      }
    }

    const header = document.querySelector<HTMLElement>('header.excel-header')
    const activeTabEl = document.querySelector<HTMLElement>('.ribbon-tabs > button.active')
    const visibleTabs = [
      ...document.querySelectorAll<HTMLElement>('.ribbon-tabs > button:not(.qa-btn)'),
    ]
      .filter((el) => el.getClientRects().length > 0)
      .map((el) => el.textContent?.trim() ?? '')
      .filter(Boolean)

    const saveBtn = document.querySelector<HTMLButtonElement>(
      '.ribbon-tabs button.qa-btn[aria-label^="Save"], .ribbon-tabs button.qa-btn[data-tip^="Save"]',
    )
    const statusMessage =
      document.querySelector<HTMLElement>('.status-bar .status-msg')?.textContent?.trim() ||
      document.querySelector<HTMLElement>('.workbook-status')?.textContent?.trim() ||
      ''
    const cellMode =
      document.querySelector<HTMLElement>('.status-bar .status-mode')?.textContent?.trim() || ''
    const zoomText =
      document.querySelector<HTMLElement>('.status-bar .zoom-value')?.textContent?.trim() || ''
    const statusStats =
      [...document.querySelectorAll<HTMLElement>('.status-bar .status-stat, .univer-sheet-stat')]
        .map((el) => el.textContent?.trim())
        .filter(Boolean)
        .join(' | ') || ''

    const openPanes: string[] = []
    if (document.querySelector('.find-replace-panel')) openPanes.push('find-replace')
    if (document.querySelector('.pivot-fields-pane')) openPanes.push('pivot-fields')
    if (document.querySelector('.chart-format-pane, .chart-panel, .chart-select-data-panel')) {
      openPanes.push('chart-panel')
    }
    if (document.querySelector('.threaded-comments-pane, .comments-pane')) {
      openPanes.push('threaded-comments')
    }
    for (const w of document.querySelectorAll<HTMLElement>('.watch-window, .tool-window')) {
      const title =
        w.querySelector('.watch-title, h2')?.textContent?.trim() ??
        w.getAttribute('aria-label') ??
        ''
      if (/link/i.test(title)) openPanes.push('external-links')
      else openPanes.push('watch-window')
    }
    if (document.querySelector('.note-pictures-pane')) openPanes.push('note-pictures')
    if (document.querySelector('.univer-sidebar, [data-u-comp="sidebar"]')) {
      openPanes.push('univer-sidebar')
    }

    const modal = [
      ...document.querySelectorAll<HTMLElement>(
        '.dialog-backdrop [role="dialog"]:not(.tool-window), [role="dialog"]:not(.tool-window), dialog.co-dialog[open]',
      ),
    ]
      .filter((el) => el.getClientRects().length > 0)
      .at(-1)
    const modalTitle = modal
      ? modal.querySelector('header, h1, h2, h3')?.textContent?.trim() ||
        modal.getAttribute('aria-label') ||
        null
      : null
    const modalButtons = modal
      ? [...modal.querySelectorAll<HTMLElement>('button')]
          .filter((b) => b.getClientRects().length > 0)
          .map((b) => b.textContent?.trim() || '')
          .filter(Boolean)
      : []

    const activeControls = [
      ...document.querySelectorAll<HTMLElement>(
        '[data-ribbon-body] button[aria-pressed="true"], [data-ribbon-body] .is-current',
      ),
    ]
      .filter((el) => el.getClientRects().length > 0)
      .map((el) => el.getAttribute('aria-label') || el.textContent?.trim() || '')
      .filter(Boolean)
      .sort()

    const toastMessages = [...document.querySelectorAll<HTMLElement>('.toast, [role="alert"]')]
      .filter((el) => el.getClientRects().length > 0)
      .map((el) => el.textContent?.trim() || '')
      .filter(Boolean)

    const formulaBarEl = document.querySelector<HTMLElement>('[data-u-comp="formula-bar"]')
    const formulaBarHeight = formulaBarEl
      ? Math.round(formulaBarEl.getBoundingClientRect().height)
      : 0
    const formatPainterActive = Boolean(
      document.querySelector(
        '[data-tip*="Format Painter"][aria-pressed="true"], [data-tip*="Format Painter"].is-current, .format-painter-active',
      ),
    )
    const notePopupCount = document.querySelectorAll(
      '[data-u-comp="note-popup"], .univer-sheet-note-popup, textarea[placeholder*="note" i]',
    ).length
    const hasDropdown = Boolean(
      document.querySelector(
        '[data-u-comp="sheets-dropdown-list"], [data-u-comp="dropdown-list"], .univer-select-dropdown, [role="listbox"]:not([hidden])',
      ),
    )
    const activeSheetRaw = wb?.getActiveSheet() as {
      getScrollState?(): { sheetViewStartRow?: number; sheetViewStartColumn?: number } | null
    } | null
    const scrollState = activeSheetRaw?.getScrollState?.()
    const scrollPos = {
      top: scrollState?.sheetViewStartRow ?? 0,
      left: scrollState?.sheetViewStartColumn ?? 0,
    }

    return {
      hasWorkbook: wb !== null,
      canSave: Boolean(saveBtn && !saveBtn.disabled),
      workbookModel,
      activeCell,
      selectionRange,
      activeTab: activeTabEl?.textContent?.trim() ?? '',
      visibleTabs,
      ribbonCollapsed: Boolean(header?.className.includes('collapsed')),
      zoomText,
      cellMode,
      statusMessage,
      statusStats,
      showingFormulas: Boolean(document.querySelector('.status-bar .status-flag')),
      formulaBarHidden: Boolean(
        document.getElementById('univer-container')?.classList.contains('formula-bar-hidden'),
      ),
      formulaBarHeight,
      formatPainterActive,
      pageLayoutView: Boolean(document.querySelector('.page-layout-view')),
      pageBreakPreview: Boolean(document.querySelector('.page-break-preview')),
      splitActive: Boolean(document.querySelector('.sheet-split-divider, .split-pane-active')),
      showRuler: (() => {
        const frame = document.querySelector<HTMLIFrameElement>(
          '.page-layout-view iframe, iframe.page-layout-frame',
        )
        const ruler = frame?.contentDocument?.querySelector<HTMLElement>('.pl-ruler')
        if (ruler) return getComputedStyle(ruler).display !== 'none'
        return Boolean(document.querySelector('.page-layout-ruler'))
      })(),
      crossHighlight: Boolean(document.querySelector('.cross-highlight-row')),
      spellcheckOn: Boolean(document.querySelector('[data-tip*="Spell"][aria-pressed="true"]')),
      openPanes: [...new Set(openPanes)].sort(),
      chartCount: document.querySelectorAll('.chart-svg, .xlsx-chart').length,
      imageCount: document.querySelectorAll('img.xlsx-image').length,
      shapeCount: document.querySelectorAll('.xlsx-shape, .xlsx-shape-drawn').length,
      slicerCount: document.querySelectorAll('.slicer-panel').length,
      timelineCount: document.querySelectorAll('.timeline-panel').length,
      traceArrowCount: document.querySelectorAll(
        '.trace-arrows-layer line, .trace-arrows-layer path',
      ).length,
      noteMarkerCount: document.querySelectorAll('.note-marker, [data-note-cell]').length,
      notePopupCount,
      hasDropdown,
      scrollPos,
      commentMarkerCount: document.querySelectorAll('.threaded-comment-marker').length,
      commentThreadCount: document.querySelectorAll('.thread-card').length,
      modalTitle,
      modalButtons,
      hasContextMenu: Boolean(
        document.querySelector('.sheet-tab-menu, .univer-menu, [role="menu"]'),
      ),
      activeControls,
      toastMessages,
    }
  })
}

export async function selectSheetAndRange(
  page: Page,
  sheetName: string,
  rangeA1: string,
): Promise<void> {
  await page.evaluate(
    ([name, a1]) => {
      const api = (
        window as {
          __genofficeDebug?: {
            univerAPI?: {
              getActiveWorkbook(): {
                getSheetByName(n: string): {
                  getRange(ref: string): { activate(): void }
                } | null
                setActiveSheet(s: unknown): void
              } | null
            }
          }
        }
      ).__genofficeDebug?.univerAPI
      const wb = api?.getActiveWorkbook()
      const sh = wb?.getSheetByName(name)
      if (!wb || !sh) return
      wb.setActiveSheet(sh)
      sh.getRange(a1).activate()
    },
    [sheetName, rangeA1] as const,
  )
  await page.waitForTimeout(150)
}

export async function prepareSheetsContext(
  session: SheetsParitySession,
  context: SheetsContextId,
): Promise<void> {
  await session.resetTo('main')
  const { page } = session

  switch (context) {
    case 'cell-number':
      await selectSheetAndRange(page, 'Data', 'B2')
      break
    case 'cell-text':
      await selectSheetAndRange(page, 'Data', 'A2')
      break
    case 'cell-empty':
      await selectSheetAndRange(page, 'Data', 'H2')
      break
    case 'cell-unreferenced-col':
      await selectSheetAndRange(page, 'Data', 'J2')
      break
    case 'cell-unreferenced-row':
      await selectSheetAndRange(page, 'Data', 'A15')
      break
    case 'cell-range':
      await selectSheetAndRange(page, 'Data', 'A2:D5')
      break
    case 'cell-formula':
      await selectSheetAndRange(page, 'Data', 'D2')
      break
    case 'cell-hyperlink':
      await selectSheetAndRange(page, 'Data', 'F4')
      break
    case 'cell-note':
      await selectSheetAndRange(page, 'Data', 'B2')
      break
    case 'cell-comment':
      await selectSheetAndRange(page, 'Data', 'C2')
      break
    case 'cell-misspelled':
      await selectSheetAndRange(page, 'Data', 'F2')
      break
    case 'cell-duplicates':
      await selectSheetAndRange(page, 'Data', 'A12:B15')
      break
    case 'cell-delimited':
      await selectSheetAndRange(page, 'Data', 'F3')
      break
    case 'cell-flash-fill':
      await selectSheetAndRange(page, 'Data', 'E8')
      break
    case 'cell-data-table':
      await selectSheetAndRange(page, 'Data', 'H12:I14')
      break
    case 'cell-dv':
      await selectSheetAndRange(page, 'Data', 'F5')
      break
    case 'cell-filtered':
      await selectSheetAndRange(page, 'Data', 'A1:D5')
      await session.runShellCommand('filter-toggle')
      await page.waitForTimeout(200)
      await selectSheetAndRange(page, 'Data', 'A2')
      break
    case 'cell-outlined':
      await selectSheetAndRange(page, 'Data', 'A2:D4')
      await session.runShellCommand('outline-group:rows')
      await page.waitForTimeout(200)
      break
    case 'cell-frozen':
      await selectSheetAndRange(page, 'Data', 'B2')
      await session.runShellCommand('freeze-here')
      await page.waitForTimeout(200)
      break
    case 'cell-table':
      await selectSheetAndRange(page, 'Data', 'B2')
      await page.waitForTimeout(150)
      break
    case 'cell-pivot':
      await selectSheetAndRange(page, 'Pivot', 'A4')
      await page.waitForTimeout(250)
      break
    case 'sheet-summary':
      await selectSheetAndRange(page, 'Summary', 'A1')
      await page.waitForTimeout(200)
      break
    case 'cell-chart': {
      await selectSheetAndRange(page, 'Summary', 'A1')
      await page.waitForTimeout(250)
      const chart = page.locator('.chart-svg, .xlsx-chart').first()
      if ((await chart.count()) > 0) {
        await chart.click({ position: { x: 10, y: 10 } }).catch(() => {})
        await page.waitForTimeout(200)
      }
      break
    }
    case 'cell-picture': {
      await selectSheetAndRange(page, 'Summary', 'A1')
      await page.waitForTimeout(250)
      const img = page.locator('img.xlsx-image').first()
      if ((await img.count()) > 0) {
        await img.click().catch(() => {})
        await page.waitForTimeout(200)
      }
      break
    }
    case 'cell-shape': {
      await selectSheetAndRange(page, 'Summary', 'A1')
      await page.waitForTimeout(250)
      const shape = page.locator('.xlsx-shape, .xlsx-shape-drawn').first()
      if ((await shape.count()) > 0) {
        await shape.click().catch(() => {})
        await page.waitForTimeout(200)
      }
      break
    }
    case 'cell-three-shapes': {
      await selectSheetAndRange(page, 'Summary', 'A1')
      await page.waitForTimeout(250)
      const shapes = page.locator('.xlsx-shape, .xlsx-shape-drawn')
      const count = await shapes.count()
      if (count >= 3) {
        await shapes
          .nth(0)
          .click()
          .catch(() => {})
        await shapes
          .nth(1)
          .click({ modifiers: ['Shift'] })
          .catch(() => {})
        await shapes
          .nth(2)
          .click({ modifiers: ['Shift'] })
          .catch(() => {})
        await page.waitForTimeout(200)
      }
      break
    }
    case 'cell-protected':
      await selectSheetAndRange(page, 'Data', 'B2')
      await session.runShellCommand('sheet-protect')
      await page.waitForTimeout(200)
      await page
        .locator(
          '[role="dialog"] button.primary, [role="dialog"] button:has-text("Protect"), [role="dialog"] button:has-text("OK")',
        )
        .first()
        .click()
        .catch(() => {})
      await page.waitForTimeout(200)
      break
    case 'undo-ready':
      await selectSheetAndRange(page, 'Data', 'B2')
      await session.runShellCommand('bold')
      await page.waitForTimeout(200)
      break
    case 'redo-ready':
      await selectSheetAndRange(page, 'Data', 'B2')
      await session.runShellCommand('bold')
      await page.waitForTimeout(200)
      await session.runShellCommand('undo')
      await page.waitForTimeout(200)
      break
    case 'clipboard-cell':
      await selectSheetAndRange(page, 'Data', 'B2')
      await session.runShellCommand('copy')
      await page.waitForTimeout(200)
      await selectSheetAndRange(page, 'Data', 'G2')
      break
    case 'clipboard-visual': {
      await selectSheetAndRange(page, 'Summary', 'A1')
      await page.waitForTimeout(250)
      const shape = page.locator('.xlsx-shape, .xlsx-shape-drawn').first()
      if ((await shape.count()) > 0) {
        await shape.click().catch(() => {})
        await page.waitForTimeout(150)
        await session.runShellCommand('visual:copy')
        await page.waitForTimeout(200)
      }
      break
    }
    case 'external-links':
      await selectSheetAndRange(page, 'Data', 'A1')
      break
  }

  await session.drainSideEffects()
}

export function checkSheetsDesktopBuild(checkout: string): void {
  const mainJs = join(checkout, 'apps/sheets/out/main/index.js')
  if (!existsSync(mainJs)) {
    throw new Error(`${mainJs} is missing; build @genoffice/sheets in GENOFFICE_DESKTOP first`)
  }
  const sidecar = join(checkout, 'apps/sheets/native/xlsx-engine/target/release/xlsx-sidecar')
  if (!existsSync(sidecar)) {
    throw new Error(`${sidecar} is missing; build xlsx-sidecar in GENOFFICE_DESKTOP first`)
  }
  const webDist = join(repository, 'web/dist/sheets.html')
  if (!existsSync(webDist)) {
    throw new Error(`${webDist} is missing; run "cd web && WEB_APPS=sheets npm run build" first`)
  }
}

export function readUpstreamCommit(): string {
  const info = JSON.parse(readFileSync(join(repository, 'web/upstream.json'), 'utf8')) as {
    base: string
  }
  return info.base
}
