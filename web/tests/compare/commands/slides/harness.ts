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
import type { SlidesParityFixtures } from './fixtures.ts'
import type {
  OutputFileObservation,
  SlidesContextId,
  SlidesDeckModel,
  SlidesNativeFileKind,
  SlidesStateSnapshot,
} from './types.ts'

export { startScreencast, type MenuEntryInfo, type NativeEvent }

const START_SCRIPT = join(import.meta.dirname, '..', 'desktop-command-start.cjs')
const WINDOW = { width: 1280, height: 720 }
const READY_DEADLINE = 25_000
const SAVE_DEADLINE = 15_000

export interface SlidesParitySession {
  side: 'desktop' | 'browser'
  version: string
  page: Page
  resetTo(fixtureKey: 'main' | 'surgical'): Promise<void>
  sendCommand(id: string, payload?: string): Promise<void>
  readMenuEntries(): Promise<MenuEntryInfo[]>
  queueNativeFile(kind: SlidesNativeFileKind): Promise<string>
  saveDeckBytes(): Promise<Buffer>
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
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
}

async function startSlidesFixtureServer(
  dist: string,
  fixtures: SlidesParityFixtures,
): Promise<StaticServer> {
  const fixtureMap: Record<string, string> = {
    '/fixtures/main.pptx': fixtures.mainPptx,
    '/fixtures/surgical.pptx': fixtures.surgicalPptx,
    '/fixtures/reuse-source.pptx': fixtures.reuseSourcePptx,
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
  const stat = statSync(filePath)
  if (stat.isDirectory()) return undefined
  const bytes = readFileSync(filePath)
  const ext = extname(filePath).toLowerCase()
  const obs: OutputFileObservation = {
    name: basename(filePath),
    ext,
    bytes: bytes.length,
  }
  if (ext === '.pptx' || ext === '.potx' || ext === '.zip') {
    try {
      obs.zipParts = Object.keys(unzipSync(bytes))
        .filter((k) => !k.endsWith('/'))
        .sort()
    } catch {}
  } else if (ext === '.pdf') {
    obs.textHead = bytes.subarray(0, 8).toString('utf8')
  }
  return obs
}

function resolveFixtureForNative(
  kind: SlidesNativeFileKind,
  fixtures: SlidesParityFixtures,
  outDir: string,
  seq: number,
): { filePaths: string[]; isSave: boolean } {
  switch (kind) {
    case 'pptx':
    case 'pptx-reuse':
      return { filePaths: [fixtures.reuseSourcePptx], isSave: false }
    case 'outline-txt':
      return { filePaths: [fixtures.outlineTxt], isSave: false }
    case 'image':
      return { filePaths: [fixtures.samplePng], isSave: false }
    case 'audio':
      return { filePaths: [fixtures.sampleWav], isSave: false }
    case 'video':
      return { filePaths: [fixtures.sampleMp4], isSave: false }
    case 'model3d':
      return { filePaths: [fixtures.sampleGlb], isSave: false }
    case 'export-dir': {
      const dir = join(outDir, `export-${seq}`)
      mkdirSync(dir, { recursive: true })
      return { filePaths: [dir], isSave: false }
    }
    case 'save-pptx':
      return { filePaths: [join(outDir, `out-${seq}.pptx`)], isSave: true }
    case 'save-potx':
      return { filePaths: [join(outDir, `out-${seq}.potx`)], isSave: true }
    case 'save-pdf':
      return { filePaths: [join(outDir, `out-${seq}.pdf`)], isSave: true }
    case 'save-video':
      return { filePaths: [join(outDir, `out-${seq}.mp4`)], isSave: true }
  }
}

export function checkSlidesDesktopBuild(checkout: string): void {
  const mainEntry = join(checkout, 'apps/slides/out/main/index.js')
  if (!existsSync(mainEntry)) {
    throw new Error(`Desktop slides build missing at ${mainEntry}`)
  }
  const webDist = join(repository, 'web/dist/slides.html')
  if (!existsSync(webDist)) {
    throw new Error(
      `Browser slides build missing at ${webDist}; run WEB_APPS=slides node scripts/build.mjs`,
    )
  }
}

export function readUpstreamCommit(): string {
  const data = JSON.parse(readFileSync(join(repository, 'web/upstream.json'), 'utf8')) as {
    base: string
  }
  return data.base
}

async function waitForSlidesReady(page: Page, expectedSlides = 3): Promise<void> {
  await page.waitForSelector('.stage-wrap canvas', { timeout: READY_DEADLINE })
  await page.waitForFunction(
    (minSlides) => {
      const thumbs = document.querySelectorAll('.thumb').length
      const api = (window as { slidesApi?: { getRenderSlides?(): Promise<unknown[]> } }).slidesApi
      return thumbs >= minSlides && Boolean(api?.getRenderSlides)
    },
    expectedSlides,
    { timeout: READY_DEADLINE },
  )
  await page.waitForTimeout(250)
}

async function cleanupSlidesUiBeforeReset(page: Page): Promise<void> {
  // Reset selection-scoped UI toggles before Escape deselects the active object.
  await page
    .evaluate(() => {
      document.querySelector<HTMLButtonElement>('.smartart-pane-close')?.click()
      for (const btn of document.querySelectorAll<HTMLElement>(
        '.ribbon-body .rb-check, .ribbon-body button',
      )) {
        if (
          /View Gridlines/i.test(btn.textContent ?? '') &&
          (btn.classList.contains('on') ||
            btn.classList.contains('active') ||
            btn.getAttribute('aria-pressed') === 'true')
        ) {
          btn.click()
        }
      }
    })
    .catch(() => {})
  await page.waitForTimeout(60)
  for (let i = 0; i < 3; i++) {
    await page.keyboard.press('Escape').catch(() => {})
    await page.waitForTimeout(80)
  }
  await page
    .evaluate(() => {
      localStorage.clear()
      const masterClose = document.querySelector<HTMLElement>('.master-close-btn')
      masterClose?.click()
      const endShow = document.querySelector<HTMLElement>('.pv-end-btn')
      endShow?.click()
      const reorderClose = document.querySelector<HTMLElement>('.reorder-done-btn, .reorder-close')
      reorderClose?.click()
      for (const btn of document.querySelectorAll<HTMLButtonElement>(
        '.modal .modal-actions button, dialog.co-dialog[open] button',
      )) {
        const txt = btn.textContent?.trim() ?? ''
        if (/^(No|Discard|Cancel|Close|Don't Save)$/i.test(txt)) btn.click()
      }
      for (const closeBtn of document.querySelectorAll<HTMLButtonElement>(
        'aside .ai-panel-header-actions button, .smartart-pane-close, .find-panel-close, .find-bar button[aria-label*="Close"]',
      )) {
        closeBtn.click()
      }
      const autoSaveOn = document.querySelector<HTMLElement>('label.autosave-toggle.on')
      autoSaveOn?.click()
    })
    .catch(() => {})
  const needsExpandOrHome = await page
    .evaluate(() => {
      const collapsed = Boolean(document.querySelector('.ribbon.ribbon-collapsed'))
      const homeTab = [
        ...document.querySelectorAll<HTMLButtonElement>(
          '.ribbon-tab:not(.ribbon-tab-file):not(.ribbon-tab-context)',
        ),
      ].find((el) => /^Home$/i.test(el.textContent?.trim() ?? ''))
      return collapsed || Boolean(homeTab && !homeTab.classList.contains('active'))
    })
    .catch(() => false)
  if (needsExpandOrHome) {
    const homeTab = page
      .locator('.ribbon-tab:not(.ribbon-tab-file):not(.ribbon-tab-context)')
      .filter({ hasText: /^Home$/i })
      .first()
    if ((await homeTab.count()) > 0) {
      await homeTab.click().catch(() => {})
    }
  }
  await page.waitForTimeout(120)
}

export async function launchSlidesDesktopSession(
  checkout: string,
  fixtures: SlidesParityFixtures,
): Promise<SlidesParitySession> {
  const userData = mkdtempSync(join(tmpdir(), 'parity-slides-desktop-'))
  const outDir = join(userData, 'out')
  mkdirSync(outDir, { recursive: true })
  writeFileSync(join(userData, 'app-settings.json'), JSON.stringify({ showAiSidebar: false }))

  const initialCopy = join(userData, 'init-main.pptx')
  copyFileSync(fixtures.mainPptx, initialCopy)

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
      join(checkout, 'apps/slides'),
      '--proxy-server=127.0.0.1:9',
      '--force-color-profile=srgb',
      '--lang=en-US',
      '--use-fake-device-for-media-stream',
      '--use-fake-ui-for-media-stream',
      initialCopy,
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
  await waitForSlidesReady(page)

  const alerts: string[] = []
  const consoleErrors: string[] = []
  let expectedSavePath: string | null = null
  let expectedExportDir: string | null = null
  let currentFilePath = initialCopy
  let currentFileMtime = statSync(initialCopy).mtimeMs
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

  const version = await page.evaluate(
    () => `Electron, Chromium ${/Chrome\/(\S+)/.exec(navigator.userAgent)?.[1] ?? 'unknown'}`,
  )

  const openCopy = async (fixtureKey: 'main' | 'surgical') => {
    const src = fixtureKey === 'main' ? fixtures.mainPptx : fixtures.surgicalPptx
    const target = join(userData, `reset-${++seq}-${fixtureKey}.pptx`)
    copyFileSync(src, target)
    currentFilePath = target
    currentFileMtime = statSync(target).mtimeMs
    expectedSavePath = null
    expectedExportDir = null

    await cleanupSlidesUiBeforeReset(page)

    await app.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows()[0]?.webContents.send(
        'slides:menu',
        'view-normal',
        undefined,
        false,
      )
    })
    await page.waitForTimeout(100)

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

    await app.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows()[0]?.webContents.send('slides:menu', 'open', undefined, false)
    })

    await page
      .waitForFunction(
        async (expectedName) => {
          const props = await (
            window as {
              slidesApi?: { getProperties(): Promise<{ file?: { path?: string } } | null> }
            }
          ).slidesApi?.getProperties()
          return Boolean(props?.file?.path?.endsWith(expectedName))
        },
        basename(target),
        { timeout: READY_DEADLINE },
      )
      .catch(() => {})
    await waitForSlidesReady(page)

    // Reset desktop React view toggles that persist across slides:menu 'open'.
    const viewFlags = await page.evaluate(async () => {
      const api = (
        window as {
          slidesApi?: {
            getViewSettings(): Promise<{
              showRuler?: boolean
              showGrid?: boolean
              showGuides?: boolean
              smartGuides?: boolean
              snapToGrid?: boolean
            } | null>
          }
        }
      ).slidesApi
      const vs = await api?.getViewSettings().catch(() => null)
      return {
        ruler: Boolean(vs?.showRuler || document.querySelector('.ruler-h')),
        grid: Boolean(vs?.showGrid || document.querySelector('.grid-overlay')),
        guides: Boolean(vs?.showGuides || document.querySelector('.guide-line')),
        snap: Boolean(vs?.snapToGrid),
      }
    })
    const smartGuidesOff = await app.evaluate(({ Menu }) => {
      const find = (items: Electron.MenuItem[]): boolean | undefined => {
        for (const item of items) {
          if (/Smart Guides$/i.test(item.label)) return item.checked
          if (item.submenu) {
            const sub = find(item.submenu.items)
            if (sub !== undefined) return sub
          }
        }
        return undefined
      }
      const checked = find(Menu.getApplicationMenu()?.items ?? [])
      return checked === false
    })
    const togglesToReset: string[] = []
    if (viewFlags.ruler) togglesToReset.push('toggle-ruler')
    if (viewFlags.grid) togglesToReset.push('toggle-gridlines')
    if (viewFlags.guides) togglesToReset.push('toggle-guides')
    if (viewFlags.snap) togglesToReset.push('toggle-snap-to-grid')
    if (smartGuidesOff) togglesToReset.push('toggle-smart-guides')
    if (togglesToReset.length > 0) {
      await app.evaluate(({ BrowserWindow }, cmds) => {
        const wc = BrowserWindow.getAllWindows()[0]?.webContents
        for (const cmd of cmds) wc?.send('slides:menu', cmd, undefined, false)
      }, togglesToReset)
      await page.waitForTimeout(100)
    }
    await page
      .evaluate(() => {
        if (!document.querySelector('.notes-pane')) {
          document.querySelector<HTMLButtonElement>('.status-notes-btn')?.click()
        }
      })
      .catch(() => {})
    await app.evaluate(({ BrowserWindow }) => {
      const wc = BrowserWindow.getAllWindows()[0]?.webContents
      wc?.send('slides:menu', 'view-normal', undefined, false)
      wc?.send('slides:menu', 'zoom-fit', undefined, false)
    })
    await page.waitForTimeout(180)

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
    async sendCommand(id, payload) {
      await app.evaluate(
        ({ BrowserWindow }, [cmd, arg]) => {
          BrowserWindow.getAllWindows()[0]?.webContents.send('slides:menu', cmd, arg, false)
        },
        [id, payload] as const,
      )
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
      if (kind === 'export-dir') expectedExportDir = resolved.filePaths[0]!
      await app.evaluate(
        (_electron, [isSave, filePaths]) => {
          const s = (
            globalThis as {
              __compareDesktopState?: { openQueue: string[]; saveQueue: string[] }
            }
          ).__compareDesktopState
          if (!s) return
          for (const filePath of filePaths) {
            if (isSave) s.saveQueue.push(filePath)
            else s.openQueue.push(filePath)
          }
        },
        [resolved.isSave, resolved.filePaths] as const,
      )
      return resolved.filePaths[0]!
    },
    async saveDeckBytes() {
      const mtimeBefore = statSync(currentFilePath).mtimeMs
      await app.evaluate(({ BrowserWindow }) => {
        BrowserWindow.getAllWindows()[0]?.webContents.send('slides:menu', 'save', undefined, false)
      })
      const deadline = Date.now() + SAVE_DEADLINE
      while (statSync(currentFilePath).mtimeMs === mtimeBefore) {
        if (Date.now() > deadline) throw new Error('desktop slides save timed out')
        await sleep(25)
      }
      await page.waitForTimeout(300)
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
      if (!outputFile && expectedExportDir && existsSync(expectedExportDir)) {
        const { readdirSync } = await import('node:fs')
        const exported = readdirSync(expectedExportDir).sort()
        if (exported.length > 0) {
          const first = join(expectedExportDir, exported[0]!)
          outputFile = {
            name: `export (${exported.length} files)`,
            ext: extname(first).toLowerCase(),
            bytes: exported.reduce((sum, f) => sum + statSync(join(expectedExportDir!, f)).size, 0),
          }
        }
      }
      if (!outputFile && currentFilePath && existsSync(currentFilePath)) {
        const mtime = statSync(currentFilePath).mtimeMs
        if (mtime !== currentFileMtime) {
          currentFileMtime = mtime
          outputFile = summarizeOutputFile(currentFilePath)
        }
      }
      expectedSavePath = null
      expectedExportDir = null
      return {
        nativeEvents,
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

export async function launchSlidesBrowserSession(
  dist: string,
  fixtures: SlidesParityFixtures,
): Promise<SlidesParitySession> {
  const server = await startSlidesFixtureServer(dist, fixtures)
  const outDir = mkdtempSync(join(tmpdir(), 'parity-slides-browser-'))
  const chrome: Browser = await chromium.launch({
    channel: process.env.BROWSER_CHANNEL,
    headless: false,
    args: [
      `--window-size=${WINDOW.width},${WINDOW.height + 100}`,
      '--force-color-profile=srgb',
      '--lang=en-US',
      '--use-fake-device-for-media-stream',
      '--use-fake-ui-for-media-stream',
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
      queueMicrotask(() => window.dispatchEvent(new Event('afterprint')))
    }
    const origContentWindow = Object.getOwnPropertyDescriptor(
      HTMLIFrameElement.prototype,
      'contentWindow',
    )
    if (origContentWindow?.get) {
      Object.defineProperty(HTMLIFrameElement.prototype, 'contentWindow', {
        get() {
          const win = origContentWindow.get!.call(this) as Window | null
          if (win && !(win as { __parityPrintHooked?: boolean }).__parityPrintHooked) {
            try {
              ;(win as { __parityPrintHooked?: boolean }).__parityPrintHooked = true
              win.print = () => {
                events.push('called-print')
                queueMicrotask(() => win.dispatchEvent(new Event('afterprint')))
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
    lastDownload = undefined
    await page.evaluate(() => localStorage.clear()).catch(() => {})
    const url = `${server.origin}/slides.html?lang=en&file=${encodeURIComponent(`/fixtures/${fixtureKey}.pptx`)}`
    await page.goto(url, { waitUntil: 'domcontentloaded' })
    await waitForSlidesReady(page)
    alerts.length = 0
    consoleErrors.length = 0
    sideEffects.length = 0
    browserNativeEvents.length = 0
  }

  await openFixture('main')
  const version = `Chromium ${chrome.version()}`

  return {
    side: 'browser',
    version,
    page,
    resetTo: openFixture,
    async sendCommand(id, payload) {
      const worker = page.workers().find((w) => w.url().includes('/slides.worker'))
      if (!worker) throw new Error('slides.worker not found')
      await worker.evaluate(
        ([cmd, arg]) =>
          postMessage({ type: 'event', channel: 'slides:menu', args: [cmd, arg, false] }),
        [id, payload] as const,
      )
    },
    async readMenuEntries() {
      const btn = page.locator('[data-application-menu], button[aria-label="Menu"]').first()
      if ((await btn.count()) === 0) return []
      await btn.click()
      await page.waitForTimeout(80)
      const out: MenuEntryInfo[] = []

      const walkLevel = async (depth: number, prefix: string) => {
        const menu = page.locator('.co-menu').nth(depth)
        if ((await menu.count()) === 0) return
        const items = await menu.locator('button').all()
        for (const it of items) {
          const label = (await it.locator('span').first().innerText()).trim()
          const enabled = (await it.getAttribute('aria-disabled')) !== 'true'
          const hasSub = (await it.getAttribute('aria-haspopup')) === 'menu'
          const checkedAttr = await it.getAttribute('aria-checked')
          const pathLabel = prefix ? `${prefix} > ${label}` : label
          if (hasSub && enabled) {
            await it.click()
            await page.waitForTimeout(50)
            await walkLevel(depth + 1, pathLabel)
          } else {
            out.push({
              id: '',
              label: pathLabel,
              enabled,
              ...(checkedAttr !== null ? { checked: checkedAttr === 'true' } : {}),
            })
          }
        }
      }

      await walkLevel(0, '')
      await page.keyboard.press('Escape')
      await page.waitForTimeout(60)
      return out
    },
    async queueNativeFile(kind) {
      const resolved = resolveFixtureForNative(kind, fixtures, outDir, ++seq)
      if (!resolved.isSave && kind !== 'export-dir') openQueue.push(...resolved.filePaths)
      return resolved.filePaths[0]!
    },
    async saveDeckBytes() {
      const downloadPromise = page.waitForEvent('download', { timeout: SAVE_DEADLINE })
      const worker = page.workers().find((w) => w.url().includes('/slides.worker'))
      if (!worker) throw new Error('slides.worker not found')
      await worker.evaluate(() =>
        postMessage({ type: 'event', channel: 'slides:menu', args: ['save', undefined, false] }),
      )
      const download = await downloadPromise
      const dest = join(outDir, `saved-${++seq}-${download.suggestedFilename()}`)
      await download.saveAs(dest)
      await page.waitForTimeout(250)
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

export async function ensureRibbonTab(page: Page, name: RegExp): Promise<boolean> {
  const tab = page.locator('.ribbon-tab:not(.ribbon-tab-file)').filter({ hasText: name }).first()
  if ((await tab.count()) === 0) return false
  const isActive = await tab.evaluate((el) => el.classList.contains('active'))
  const isCollapsed = await page.evaluate(() =>
    Boolean(document.querySelector('.ribbon.ribbon-collapsed')),
  )
  if (!isActive || isCollapsed) {
    await tab.click()
    await page.waitForTimeout(150)
  }
  return true
}

export async function selectSlideAndElement(
  page: Page,
  slideIndex: number,
  matcher?: { name?: string; text?: string; type?: string; index?: number },
): Promise<string | null> {
  return page.evaluate(
    async ({ slideIdx, match }) => {
      const ctrl = (
        window as {
          __genofficeControl?: (req: unknown) => Promise<{ status: string; result?: unknown }>
        }
      ).__genofficeControl
      const api = (
        window as {
          slidesApi?: {
            getRenderSlides(): Promise<
              Array<{
                nodes: Array<{
                  sourceId: string
                  durableId?: string
                  type: string
                  decoration?: boolean
                  background?: boolean
                  text?: { lines?: Array<{ align?: string; runs?: Array<{ text: string }> }> }
                }>
              }>
            >
            listObjects?(slideIndex: number): Promise<Array<{ sourceId: string; name?: string }>>
          }
        }
      ).slidesApi
      if (!ctrl || !api) return null
      if (!match) {
        await ctrl({ cmd: 'goto', target: { kind: 'slide', slide: slideIdx } })
        return null
      }
      const slides = await api.getRenderSlides()
      const slide = slides[slideIdx]
      if (!slide) return null
      const candidates = slide.nodes.filter((n) => !n.decoration && !n.background)
      const textOf = (n: (typeof candidates)[number]) =>
        (n.text?.lines ?? [])
          .map((l) => (l.runs ?? []).map((r) => r.text).join(''))
          .join('\n')
          .trim()
      let picked = candidates[0]
      if (match.name && api.listObjects) {
        const objs = await api.listObjects(slideIdx).catch(() => [])
        const hit = objs.find((o) => o.name === match.name)
        picked = hit ? candidates.find((n) => n.sourceId === hit.sourceId) : undefined
      } else if (match.text) {
        picked = candidates.find((n) => textOf(n).includes(match.text!))
      } else if (match.type) {
        const typed = candidates.filter((n) => n.type === match.type)
        picked = typed[match.index ?? 0]
      } else if (match.index !== undefined) {
        picked = candidates[match.index]
      }
      if (!picked) return null
      const elId = picked.durableId ?? picked.sourceId
      await ctrl({ cmd: 'goto', target: { kind: 'slide', slide: slideIdx, el: elId } })
      return elId
    },
    { slideIdx: slideIndex, match: matcher },
  )
}

export async function clickNodeOnStage(
  page: Page,
  slideIndex: number,
  matcher: { name?: string; text?: string; type?: string; index?: number },
  opts: { shift?: boolean; dblclick?: boolean; right?: boolean } = {},
): Promise<boolean> {
  const pt = await page.evaluate(
    async ({ slideIdx, match }) => {
      const api = (
        window as {
          slidesApi?: {
            getRenderSlides(): Promise<
              Array<{
                widthPx: number
                heightPx: number
                nodes: Array<{
                  sourceId: string
                  type: string
                  decoration?: boolean
                  background?: boolean
                  box: { x: number; y: number; w: number; h: number }
                  text?: { lines?: Array<{ align?: string; runs?: Array<{ text: string }> }> }
                }>
              }>
            >
            listObjects?(slideIndex: number): Promise<Array<{ sourceId: string; name?: string }>>
          }
        }
      ).slidesApi
      const stage = document.querySelector<HTMLElement>('.stage-rel')
      if (!api || !stage) return null
      const slides = await api.getRenderSlides()
      const slide = slides[slideIdx]
      if (!slide) return null
      const candidates = slide.nodes.filter((n) => !n.decoration && !n.background)
      const textOf = (n: (typeof candidates)[number]) =>
        (n.text?.lines ?? [])
          .map((l) => (l.runs ?? []).map((r) => r.text).join(''))
          .join('\n')
          .trim()
      let picked = candidates[0]
      if (match.name && api.listObjects) {
        const objs = await api.listObjects(slideIdx).catch(() => [])
        const hit = objs.find((o) => o.name === match.name)
        picked = hit ? candidates.find((n) => n.sourceId === hit.sourceId) : undefined
      } else if (match.text) {
        picked = candidates.find((n) => textOf(n).includes(match.text!))
      } else if (match.type) {
        picked = candidates.filter((n) => n.type === match.type)[match.index ?? 0]
      } else if (match.index !== undefined) {
        picked = candidates[match.index]
      }
      if (!picked) return null
      const rect = stage.getBoundingClientRect()
      const sx = rect.width / slide.widthPx
      const sy = rect.height / slide.heightPx
      return {
        x: rect.left + (picked.box.x + picked.box.w / 2) * sx,
        y: rect.top + (picked.box.y + picked.box.h / 2) * sy,
      }
    },
    { slideIdx: slideIndex, match: matcher },
  )
  if (!pt) return false
  if (opts.shift) await page.keyboard.down('Shift')
  try {
    if (opts.dblclick) {
      await page.mouse.dblclick(pt.x, pt.y)
    } else {
      await page.mouse.click(pt.x, pt.y, { button: opts.right ? 'right' : 'left' })
    }
  } finally {
    if (opts.shift) await page.keyboard.up('Shift')
  }
  await page.waitForTimeout(150)
  return true
}

export async function prepareSlidesContext(
  session: SlidesParitySession,
  context: SlidesContextId,
): Promise<void> {
  await session.resetTo('main')
  const { page } = session

  switch (context) {
    case 'slide-canvas':
      await selectSlideAndElement(page, 0)
      await page.waitForTimeout(150)
      break
    case 'slide-title':
      await selectSlideAndElement(page, 0, { name: 'Title 1' })
      await page.waitForTimeout(150)
      break
    case 'slide-text-editing':
      await selectSlideAndElement(page, 0, { name: 'Title 1' })
      await page.waitForTimeout(150)
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
      await page.keyboard.press('Enter')
      await page.waitForSelector('.slide-text-editor', { timeout: 3000 }).catch(() => {})
      await page.waitForTimeout(120)
      break
    case 'slide-shape':
      await selectSlideAndElement(page, 0, { name: 'Shape Alpha' })
      await page.waitForTimeout(150)
      break
    case 'slide-two-shapes':
      await selectSlideAndElement(page, 0)
      await page.waitForTimeout(100)
      await clickNodeOnStage(page, 0, { name: 'Shape Alpha' })
      await clickNodeOnStage(page, 0, { name: 'Shape Beta' }, { shift: true })
      await page.waitForTimeout(150)
      break
    case 'slide-three-shapes':
      await selectSlideAndElement(page, 0)
      await page.waitForTimeout(100)
      await clickNodeOnStage(page, 0, { name: 'Shape Alpha' })
      await clickNodeOnStage(page, 0, { name: 'Shape Beta' }, { shift: true })
      await clickNodeOnStage(page, 0, { name: 'Shape Gamma' }, { shift: true })
      await page.waitForTimeout(150)
      break
    case 'slide-group':
      await selectSlideAndElement(page, 0, { name: 'Sample Group' })
      await page.waitForTimeout(150)
      break
    case 'slide-ungrouped':
      await selectSlideAndElement(page, 0, { name: 'Sample Group' })
      await page.waitForTimeout(120)
      await session.sendCommand('ungroup')
      await page.waitForTimeout(200)
      break
    case 'slide-picture':
      await selectSlideAndElement(page, 1, { type: 'picture' })
      await page.waitForTimeout(200)
      break
    case 'slide-table':
      await selectSlideAndElement(page, 1, { type: 'table' })
      await page.waitForTimeout(180)
      await clickNodeOnStage(page, 1, { type: 'table' })
      await page.waitForTimeout(180)
      break
    case 'slide-chart':
      await selectSlideAndElement(page, 2, { type: 'chart' })
      await page.waitForTimeout(200)
      break
    case 'slide-smartart':
      await selectSlideAndElement(page, 0)
      await session.sendCommand('insert-smartart', 'list')
      await page.waitForTimeout(350)
      if ((await page.locator('.smartart-pane').count()) === 0) {
        await session.sendCommand('smartart-text-pane')
      }
      await page.waitForSelector('.smartart-pane-line', { timeout: 3000 }).catch(() => {})
      await page
        .locator('.smartart-pane-line')
        .nth(1)
        .click()
        .catch(() => {})
      await page.waitForTimeout(150)
      break
    case 'slide-smartart-org':
      await selectSlideAndElement(page, 0)
      await session.sendCommand('insert-smartart', 'hierarchy')
      await page.waitForTimeout(350)
      if ((await page.locator('.smartart-pane').count()) === 0) {
        await session.sendCommand('smartart-text-pane')
      }
      await page.waitForSelector('.smartart-pane-line', { timeout: 3000 }).catch(() => {})
      await page
        .locator('.smartart-pane-line')
        .nth(0)
        .click()
        .catch(() => {})
      await page.waitForTimeout(150)
      break
    case 'slide-smartart-pic':
      await selectSlideAndElement(page, 0)
      await session.sendCommand('insert-smartart', 'radialList')
      await page.waitForTimeout(350)
      await session.queueNativeFile('image')
      await clickNodeOnStage(page, 0, { type: 'group', index: 1 }, { right: true })
      await page.waitForTimeout(150)
      await page
        .locator('.ctx-menu .ctx-item')
        .filter({ hasText: /Change Picture/i })
        .first()
        .hover()
        .catch(() => {})
      await page.waitForTimeout(150)
      await page
        .locator('.ctx-submenu .ctx-item, .ctx-menu .ctx-item')
        .filter({ hasText: /From.*File|This Device/i })
        .first()
        .click()
        .catch(() => {})
      await page.waitForTimeout(400)
      break
    case 'slide-animated':
      await selectSlideAndElement(page, 0, { name: 'Title 1' })
      await page.waitForTimeout(180)
      break
    case 'slide-ink': {
      await selectSlideAndElement(page, 0)
      await ensureRibbonTab(page, /^Draw$/i)
      await page.locator('.ribbon-body .ink-pen-slot').first().click()
      await page.waitForTimeout(150)
      const box = await page.locator('.stage-rel').first().boundingBox()
      if (box) {
        await page.mouse.move(box.x + box.width * 0.2, box.y + box.height * 0.2)
        await page.mouse.down()
        await page.mouse.move(box.x + box.width * 0.45, box.y + box.height * 0.35, { steps: 6 })
        await page.mouse.up()
        await page.waitForTimeout(350)
      }
      await page
        .locator('.ribbon-body .rb-big')
        .first()
        .click()
        .catch(() => {})
      await page.waitForTimeout(150)
      break
    }
    case 'slide-section':
      await selectSlideAndElement(page, 0)
      await session.sendCommand('add-section')
      await page.waitForTimeout(200)
      break
    case 'slide-guide':
      await selectSlideAndElement(page, 0)
      await session.sendCommand('add-guide', 'v')
      await page.waitForTimeout(200)
      break
    case 'slide-clipboard':
      await selectSlideAndElement(page, 0, { name: 'Shape Alpha' })
      await page.waitForTimeout(120)
      await session.sendCommand('copy')
      await page.waitForTimeout(250)
      break
    case 'slide-format-copied':
      await selectSlideAndElement(page, 0, { name: 'Shape Alpha' })
      await page.waitForTimeout(120)
      await session.sendCommand('pick-up-style')
      await page.waitForTimeout(150)
      await selectSlideAndElement(page, 0, { name: 'Shape Beta' })
      await page.waitForTimeout(150)
      break
    case 'slide-undo-ready':
      await selectSlideAndElement(page, 0, { name: 'Shape Alpha' })
      await session.sendCommand('rotate-right')
      await page.waitForTimeout(200)
      break
    case 'slide-redo-ready':
      await selectSlideAndElement(page, 0, { name: 'Shape Alpha' })
      await session.sendCommand('rotate-right')
      await page.waitForTimeout(200)
      await session.sendCommand('undo')
      await page.waitForTimeout(200)
      break
    case 'slide-model3d':
      await selectSlideAndElement(page, 0)
      await session.queueNativeFile('model3d')
      await session.sendCommand('insert-3d-model')
      await page
        .waitForFunction(
          () => Boolean(document.querySelector('.ribbon-tab-context')?.textContent?.match(/3D/i)),
          undefined,
          { timeout: 5000 },
        )
        .catch(() => {})
      await page.waitForTimeout(250)
      break
  }
  await session.drainSideEffects()
}

export async function drawInkStrokeOnSlide(page: Page, slideIndex: number): Promise<void> {
  await selectSlideAndElement(page, slideIndex)
  await ensureRibbonTab(page, /^Draw$/i)
  await page.locator('.ribbon-body .ink-pen-slot').first().click()
  await page.waitForTimeout(150)
  const box = await page.locator('.stage-rel').first().boundingBox()
  if (box) {
    await page.mouse.move(box.x + box.width * 0.2, box.y + box.height * 0.2)
    await page.mouse.down()
    await page.mouse.move(box.x + box.width * 0.45, box.y + box.height * 0.35, { steps: 6 })
    await page.mouse.up()
    await page.waitForTimeout(350)
  }
  await page
    .locator('.ribbon-body .rb-big')
    .first()
    .click()
    .catch(() => {})
  await page.waitForTimeout(150)
}

export async function captureSlidesSnapshot(page: Page): Promise<SlidesStateSnapshot> {
  return page.evaluate(async () => {
    type RawRun = {
      text: string
      bold?: boolean
      italic?: boolean
      underline?: boolean
      strike?: boolean
      baselinePct?: number
      fontSizePx?: number
      color?: string
      noProof?: boolean
      lang?: string
      cap?: string
      srcFontFamily?: string
      letterSpacingPt?: number
      equation?: unknown
    }
    type RawText = {
      anchor?: string
      vert?: string
      columns?: { count: number; gapEmu: number }
      insets?: { l: number; t: number; r: number; b: number }
      lines?: Array<{
        align?: string
        para?: unknown
        runs?: RawRun[]
      }>
    }
    type RawCell = {
      row: number
      col: number
      gridSpan?: number
      rowSpan?: number
      fill?: unknown
      text?: RawText
    }
    type RawNode = {
      type: string
      name?: string
      sourceId: string
      durableId?: string
      decoration?: boolean
      background?: boolean
      box: {
        x: number
        y: number
        w: number
        h: number
        rotationDeg?: number
        flipH?: boolean
        flipV?: boolean
      }
      locked?: boolean
      hidden?: boolean
      text?: RawText
      fill?: unknown
      stroke?: unknown
      gridX?: number[]
      gridY?: number[]
      styleFlags?: { firstRow: boolean; bandRow: boolean }
      cells?: RawCell[]
      styleInfo?: { presetKind?: string; kind?: string }
      smartArt?: {
        layout?: string
        rtl?: boolean
        colors?: string
        style?: string
        recolor?: boolean
        items?: unknown
        nodes?: Array<{ path: number[]; x: number; y: number }>
      }
      model3d?: { ax?: number; ay?: number; az?: number }
      children?: RawNode[]
    }
    type RawSlide = {
      hidden?: boolean
      widthPx: number
      heightPx: number
      background?: unknown
      nodes: RawNode[]
    }
    const api = (
      window as {
        slidesApi?: {
          getRenderSlides(): Promise<RawSlide[]>
          getSlideSize(): Promise<{ cx: number; cy: number } | null>
          getReadOnly(): Promise<{ recommended?: boolean } | boolean>
          getSections(): Promise<Array<{ name: string; startIndex: number }>>
          getCustomShows(): Promise<
            Array<{ name: string; slideIndices?: number[]; slides?: unknown[] }>
          >
          getShowSetup(): Promise<unknown>
          getProperties(): Promise<Record<string, unknown> | null>
          getNotes(i: number): Promise<string>
          getComments(i: number): Promise<unknown[]>
          getTransition(i: number): Promise<unknown>
          getAnimations(i: number): Promise<unknown[]>
          getViewSettings(): Promise<{
            showRuler?: boolean
            showGrid?: boolean
            showGuides?: boolean
            smartGuides?: boolean
            snapToGrid?: boolean
            guides?: unknown[]
          } | null>
          isDirty(): Promise<boolean>
        }
      }
    ).slidesApi

    const ctrl = (
      window as {
        __genofficeControl?: (req: unknown) => Promise<{
          status: string
          result?: { slide?: number; elements?: string[]; types?: string[] }
        }>
      }
    ).__genofficeControl

    const extractText = (t?: { lines?: Array<{ runs?: Array<{ text: string }> }> }): string =>
      (t?.lines ?? [])
        .map((line) => (line.runs ?? []).map((r) => r.text).join(''))
        .join('\n')
        .trim()

    const extractRuns = (t?: RawText) => {
      const out = []
      for (const line of t?.lines ?? []) {
        for (const r of line.runs ?? []) {
          if (!r.text) continue
          out.push({
            bold: Boolean(r.bold),
            italic: Boolean(r.italic),
            underline: Boolean(r.underline),
            ...(r.strike ? { strike: true } : {}),
            ...(r.baselinePct ? { baselinePct: r.baselinePct } : {}),
            fontSizePx: Math.round(r.fontSizePx ?? 0),
            color: r.color ?? '',
            ...(r.noProof ? { noProof: true } : {}),
            ...(r.lang ? { lang: r.lang } : {}),
            ...(r.cap ? { cap: r.cap } : {}),
            ...(r.srcFontFamily ? { srcFontFamily: r.srcFontFamily } : {}),
            ...(r.letterSpacingPt !== undefined ? { letterSpacingPt: r.letterSpacingPt } : {}),
          })
        }
      }
      return out
    }

    let deckModel: SlidesDeckModel | null = null
    let dirty = false
    let viewSettings: {
      showRuler?: boolean
      showGrid?: boolean
      showGuides?: boolean
      smartGuides?: boolean
      snapToGrid?: boolean
      guides?: unknown[]
    } | null = null

    if (api) {
      const [slides, slideSize, ro, sections, customShows, showSetup, props, vs, isDirty] =
        await Promise.all([
          api.getRenderSlides().catch(() => [] as RawSlide[]),
          api.getSlideSize().catch(() => null),
          api.getReadOnly().catch(() => false),
          api.getSections().catch(() => []),
          api.getCustomShows().catch(() => []),
          api.getShowSetup().catch(() => null),
          api.getProperties().catch(() => null),
          api.getViewSettings().catch(() => null),
          api.isDirty().catch(() => false),
        ])
      dirty = Boolean(isDirty)
      viewSettings = vs
      const readOnlyRecommended =
        typeof ro === 'boolean'
          ? ro
          : Boolean((ro as { recommended?: boolean } | null)?.recommended)
      const slideSnaps = await Promise.all(
        slides.map(async (s, index) => {
          const [notes, comments, transition, animations] = await Promise.all([
            api.getNotes(index).catch(() => ''),
            api.getComments(index).catch(() => []),
            api.getTransition(index).catch(() => null),
            api.getAnimations(index).catch(() => []),
          ])
          const nodes = s.nodes
            .filter((n) => !n.decoration && !n.background)
            .map((n) => {
              const hasEquation = Boolean(
                n.text?.lines?.some((l) => l.runs?.some((r) => Boolean(r.equation))),
              )
              const textRuns = extractRuns(n.text)
              return {
                type: n.type,
                ...(n.name ? { name: n.name } : {}),
                x: hasEquation ? 0 : Math.round(n.box.x),
                y: Math.round(n.box.y),
                w: hasEquation ? 0 : Math.round(n.box.w),
                h: Math.round(n.box.h),
                rotationDeg: Math.round(n.box.rotationDeg ?? 0),
                ...(n.box.flipH ? { flipH: true } : {}),
                ...(n.box.flipV ? { flipV: true } : {}),
                locked: Boolean(n.locked),
                hidden: Boolean(n.hidden),
                text: extractText(n.text),
                ...(n.text?.lines?.[0]?.align ? { align: n.text.lines[0].align } : {}),
                ...(n.text?.anchor ? { textAnchor: n.text.anchor } : {}),
                ...(n.text?.vert ? { textVert: n.text.vert } : {}),
                ...(n.text?.columns ? { textColumns: n.text.columns } : {}),
                ...(n.text?.lines?.[0]?.para ? { textPara: n.text.lines[0].para } : {}),
                ...(textRuns.length > 0 ? { textRuns } : {}),
                ...(n.fill ? { fill: n.fill } : {}),
                ...(n.stroke ? { stroke: n.stroke } : {}),
                ...(n.cells
                  ? {
                      rows: n.gridY ? Math.max(0, n.gridY.length - 1) : 0,
                      cols: n.gridX ? Math.max(0, n.gridX.length - 1) : 0,
                      ...(n.gridX ? { gridX: n.gridX.map((v) => Math.round(v)) } : {}),
                      ...(n.gridY ? { gridY: n.gridY.map((v) => Math.round(v)) } : {}),
                      ...(n.styleFlags ? { tableStyleFlags: n.styleFlags } : {}),
                      cells: n.cells.map((c) => ({
                        row: c.row,
                        col: c.col,
                        ...(c.gridSpan && c.gridSpan > 1 ? { gridSpan: c.gridSpan } : {}),
                        ...(c.rowSpan && c.rowSpan > 1 ? { rowSpan: c.rowSpan } : {}),
                        text: extractText(c.text),
                        ...(c.text?.anchor ? { anchor: c.text.anchor } : {}),
                        ...(c.text?.insets
                          ? {
                              insets: {
                                l: Math.round(c.text.insets.l),
                                t: Math.round(c.text.insets.t),
                                r: Math.round(c.text.insets.r),
                                b: Math.round(c.text.insets.b),
                              },
                            }
                          : {}),
                        ...(c.fill ? { fill: c.fill } : {}),
                      })),
                    }
                  : {}),
                ...(n.styleInfo ? { chartKind: n.styleInfo.presetKind ?? n.styleInfo.kind } : {}),
                ...(n.smartArt
                  ? {
                      smartArtLayout: n.smartArt.layout,
                      smartArtRtl: Boolean(n.smartArt.rtl),
                      smartArtColors: n.smartArt.colors,
                      smartArtStyle: n.smartArt.style,
                      smartArtRecolor: Boolean(n.smartArt.recolor),
                      smartArtItems: n.smartArt.items,
                      ...(n.smartArt.nodes
                        ? {
                            smartArtNodes: n.smartArt.nodes.map((nd) => ({
                              p: nd.path,
                              x: Math.round(nd.x),
                              y: Math.round(nd.y),
                            })),
                          }
                        : {}),
                    }
                  : {}),
                ...(n.model3d ? { model3dRot: n.model3d } : {}),
                ...(n.children
                  ? {
                      childCount: n.children.length,
                      childFills: n.children.map((c) => c.fill ?? null),
                      childBold: n.children.map((c) =>
                        Boolean(c.text?.lines?.[0]?.runs?.[0]?.bold),
                      ),
                    }
                  : {}),
              }
            })
          return {
            index,
            hidden: Boolean(s.hidden),
            widthPx: Math.round(s.widthPx),
            heightPx: Math.round(s.heightPx),
            ...(s.background ? { background: s.background } : {}),
            ...(transition ? { transition } : {}),
            animationCount: Array.isArray(animations) ? animations.length : 0,
            notes: typeof notes === 'string' ? notes.trim() : '',
            commentCount: Array.isArray(comments) ? comments.length : 0,
            nodes,
          }
        }),
      )
      const cleanProps: Record<string, unknown> = {}
      if (props && typeof props === 'object') {
        for (const [k, v] of Object.entries(props)) {
          if (k === 'file' || k === 'created' || k === 'modified' || k === 'revision') continue
          cleanProps[k] = v
        }
      }
      deckModel = {
        slideCount: slides.length,
        slideSize,
        readOnlyRecommended,
        sections: (sections ?? []).map((s) => ({ name: s.name, startIndex: s.startIndex })),
        customShows: (customShows ?? []).map((cs) => ({
          name: cs.name,
          slideCount: (cs.slideIndices ?? cs.slides ?? []).length,
        })),
        showSetup,
        properties: cleanProps,
        slides: slideSnaps,
      }
    }

    const selRes = ctrl ? await Promise.resolve(ctrl({ cmd: 'selection' })).catch(() => null) : null
    const currentSlide = selRes?.status === 'ok' ? (selRes.result?.slide ?? 0) : 0
    const selectedTypes = selRes?.status === 'ok' ? (selRes.result?.types ?? []) : []

    const activeTab =
      document.querySelector<HTMLElement>('.ribbon-tab.active')?.textContent?.trim() ?? ''
    const visibleTabs = [...document.querySelectorAll<HTMLElement>('.ribbon-tab')]
      .filter((el) => el.getClientRects().length > 0)
      .map((el) => el.textContent?.trim() ?? '')
      .filter(Boolean)
    const ribbonCollapsed = Boolean(document.querySelector('.ribbon.ribbon-collapsed'))

    const viewMode: SlidesStateSnapshot['viewMode'] = document.querySelector('.sorter-view')
      ? 'sorter'
      : document.querySelector('.notes-page-view')
        ? 'notes'
        : document.querySelector('.outline-pane')
          ? 'outline'
          : document.querySelector('.reading-view')
            ? 'reading'
            : 'normal'

    const openPanes = [
      ...document.querySelectorAll<HTMLElement>(
        'aside .ai-panel-title, .smartart-pane .smartart-pane-head span',
      ),
    ]
      .filter((el) => el.getClientRects().length > 0)
      .map((el) => el.textContent?.trim() ?? '')
      .filter(Boolean)
      .sort()

    const toastMessages = [...document.querySelectorAll<HTMLElement>('.toast, .toast-item')]
      .map((el) => el.textContent?.trim() ?? '')
      .filter(Boolean)

    return {
      dirty,
      deckModel,
      currentSlide,
      selectedTypes,
      activeTab,
      visibleTabs,
      ribbonCollapsed,
      viewMode,
      masterOpen: Boolean(document.querySelector('.master-view, .master-close-btn')),
      slideShowOpen: Boolean(document.querySelector('.slideshow')),
      presenterOpen: Boolean(document.querySelector('.presenter')),
      reorderOpen: Boolean(document.querySelector('.reorder-view')),
      cropActive: Boolean(document.querySelector('.crop-overlay, .crop-bar')),
      inkTool: document.querySelector('.ink-pen-slot.armed')
        ? 'pen'
        : (document.querySelector<HTMLElement>('.ribbon-body .rb-big.armed')?.textContent?.trim() ??
          'select'),
      inkHidden: Boolean(
        document.querySelector('.rb-btn.active[data-ink-hidden], [data-ink-hidden="true"]'),
      ),
      showRuler: Boolean(viewSettings?.showRuler || document.querySelector('.ruler-h, .ruler-v')),
      showGrid: Boolean(viewSettings?.showGrid || document.querySelector('.grid-overlay')),
      showGuides: Boolean(viewSettings?.showGuides || document.querySelector('.guide-line')),
      smartGuides: Boolean(viewSettings?.smartGuides),
      snapToGrid: Boolean(viewSettings?.snapToGrid),
      guideCount: Array.isArray(viewSettings?.guides) ? viewSettings.guides.length : 0,
      guideColors: Array.isArray(viewSettings?.guides)
        ? (viewSettings.guides as Array<{ color?: string }>).map((g) => g.color ?? '')
        : [],
      visibleThumbCount: document.querySelectorAll('.thumb').length,
      tableMergeEnabled: (() => {
        const btn = [...document.querySelectorAll<HTMLButtonElement>('.ribbon-body button')].find(
          (b) => /Merge Cells/i.test(b.textContent ?? ''),
        )
        return Boolean(btn && !btn.disabled)
      })(),
      tableGridlines: (() => {
        const btn = [
          ...document.querySelectorAll<HTMLElement>('.ribbon-body .rb-check, .ribbon-body button'),
        ].find((b) => /View Gridlines/i.test(b.textContent ?? ''))
        return Boolean(
          btn?.classList.contains('on') ||
          btn?.classList.contains('active') ||
          btn?.getAttribute('aria-pressed') === 'true',
        )
      })(),
      autoCorrectPrefs: localStorage.getItem('slides.autocorrect') ?? '',
      notesOpen: Boolean(document.querySelector('.notes-pane')),
      zoomText: document.querySelector('.slideshow, .presenter')
        ? ''
        : (document.querySelector<HTMLElement>('.zoom-value')?.textContent?.trim() ?? ''),
      statusSlideText:
        document.querySelector<HTMLElement>('.status-bar .status-item')?.textContent?.trim() ?? '',
      statusMessage:
        document
          .querySelector<HTMLElement>('.status-bar .status-msg')
          ?.textContent?.replace(/^\s*—\s*/, '')
          .trim() ?? '',
      openPanes,
      hasFindBar: Boolean(document.querySelector('.find-panel, .find-bar')),
      textEditing: Boolean(document.querySelector('.slide-text-editor')),
      toastMessages,
    }
  })
}
