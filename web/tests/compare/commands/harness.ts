import { execFileSync } from 'node:child_process'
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
import {
  _electron,
  chromium,
  type Browser,
  type BrowserContext,
  type CDPSession,
  type ElectronApplication,
  type Page,
} from '@playwright/test'
import { unzipSync } from 'fflate'
import { repository } from '../sides.ts'
import { useOpenDialog } from './dialogs.ts'
import type { ParityFixtures } from './fixtures.ts'
import { sanitizePublicText } from './judge.ts'
import type {
  ContextId,
  EditorStateSnapshot,
  NativeFileKind,
  OutputFileObservation,
} from './types.ts'

const START_SCRIPT = join(import.meta.dirname, 'desktop-command-start.cjs')
const WINDOW = { width: 1560, height: 800 }

export interface MenuEntryInfo {
  id: string
  label: string
  enabled: boolean
  checked?: boolean
}

export interface NativeEvent {
  kind: string
  title?: string
  message?: string
  detail?: string
  buttons?: string[]
  returned?: string | null
  path?: string
}

export interface ParitySession {
  side: 'desktop' | 'browser'
  version: string
  page: Page
  resetTo(fixtureKey: 'main' | 'reviewed'): Promise<void>
  sendMenuCommand(id: string, payload?: string): Promise<void>
  clickMenuItem(labelPath: string): Promise<boolean>
  readMenuEntries(): Promise<MenuEntryInfo[]>
  queueNativeFile(kind: NativeFileKind): Promise<string>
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
  '.aff': 'text/plain; charset=utf-8',
  '.dic': 'text/plain; charset=utf-8',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
}

async function startMultiFixtureServer(
  dist: string,
  fixtures: ParityFixtures,
): Promise<StaticServer> {
  const fixtureMap: Record<string, string> = {
    '/fixtures/main.docx': fixtures.mainDocx,
    '/fixtures/reviewed.docx': fixtures.reviewedDocx,
    '/fixtures/snippet.docx': fixtures.snippetDocx,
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

async function waitForEditorReady(page: Page, timeout = 45_000): Promise<void> {
  await page.waitForFunction(
    () => {
      const app = (window as { __aidocs?: { editor?: unknown } }).__aidocs
      return Boolean(app?.editor && document.querySelector('.ProseMirror.doc-page'))
    },
    undefined,
    { timeout },
  )
  await page.waitForTimeout(350)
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
  if (ext === '.docx' || ext === '.dotx' || ext === '.thmx') {
    try {
      obs.zipParts = Object.keys(unzipSync(bytes))
        .filter((k) => !k.endsWith('/'))
        .sort()
    } catch {}
  } else if (ext === '.html' || ext === '.md' || ext === '.txt') {
    obs.textHead = sanitizePublicText(bytes.toString('utf8')).slice(0, 400)
  }
  return obs
}

function resolveFixtureForNative(
  kind: NativeFileKind,
  fixtures: ParityFixtures,
  outDir: string,
  seq: number,
): { filePaths: string[]; isSave: boolean } {
  switch (kind) {
    case 'image':
      return { filePaths: [fixtures.samplePng], isSave: false }
    case 'docx':
      return { filePaths: [fixtures.snippetDocx], isSave: false }
    case 'docx-pair':
      return { filePaths: [fixtures.mainDocx, fixtures.snippetDocx], isSave: false }
    case 'dotx':
      return { filePaths: [fixtures.sampleDotx], isSave: false }
    case 'csv':
      return { filePaths: [fixtures.recipientsCsv], isSave: false }
    case 'concordance':
      return { filePaths: [fixtures.concordanceDocx], isSave: false }
    case 'theme':
      return { filePaths: [fixtures.snippetDocx], isSave: false }
    case 'save-docx':
      return { filePaths: [join(outDir, `out-${seq}.docx`)], isSave: true }
    case 'save-dotx':
      return { filePaths: [join(outDir, `out-${seq}.dotx`)], isSave: true }
    case 'save-html':
      return { filePaths: [join(outDir, `out-${seq}.html`)], isSave: true }
    case 'save-md':
      return { filePaths: [join(outDir, `out-${seq}.md`)], isSave: true }
    case 'save-thmx':
      return { filePaths: [join(outDir, `out-${seq}.thmx`)], isSave: true }
  }
}

export async function launchDesktopSession(
  checkout: string,
  fixtures: ParityFixtures,
): Promise<ParitySession> {
  const userData = mkdtempSync(join(tmpdir(), 'parity-desktop-'))
  const outDir = join(userData, 'out')
  mkdirSync(outDir, { recursive: true })
  const mainCopy = join(userData, 'parity-main.docx')
  const reviewedCopy = join(userData, 'parity-reviewed.docx')
  copyFileSync(fixtures.mainDocx, mainCopy)
  copyFileSync(fixtures.reviewedDocx, reviewedCopy)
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
      join(checkout, 'apps/docs'),
      '--proxy-server=127.0.0.1:9',
      '--force-color-profile=srgb',
      '--lang=en-US',
      mainCopy,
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
  await waitForEditorReady(page)

  const alerts: string[] = []
  const consoleErrors: string[] = []
  let expectedSavePath: string | null = null
  let currentDocPath = mainCopy
  let currentDocMtime = statSync(mainCopy).mtimeMs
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

  return {
    side: 'desktop',
    version,
    page,
    async resetTo(fixtureKey) {
      const src = fixtureKey === 'main' ? fixtures.mainDocx : fixtures.reviewedDocx
      const target = join(userData, `reset-${++seq}-${fixtureKey}.docx`)
      copyFileSync(src, target)
      currentDocPath = target
      currentDocMtime = statSync(target).mtimeMs
      expectedSavePath = null
      await app.evaluate(() => {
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
        s.openQueue = []
        s.saveQueue = []
        s.events = []
        for (const w of s.extraWindows.splice(0)) {
          if (!w.isDestroyed()) w.destroy()
        }
        s.messageResponse = (opts) => {
          const buttons = opts.buttons || []
          const dontSave = buttons.findIndex((b) => /don't save|discard|저장 안/i.test(b))
          return dontSave >= 0 ? dontSave : 0
        }
      })
      await page.evaluate(() => localStorage.clear()).catch(() => {})
      await page.reload({ waitUntil: 'domcontentloaded' })
      await page.waitForFunction(
        () => Boolean((window as { __aidocs?: { openPath?: unknown } }).__aidocs?.openPath),
        undefined,
        { timeout: 15_000 },
      )
      await page.evaluate((p) => {
        const appObj = (window as { __aidocs?: { openPath(path: string): Promise<unknown> } })
          .__aidocs
        return appObj?.openPath(p)
      }, target)
      await waitForEditorReady(page)
      await page.evaluate(() => {
        const ctl = (window as { __genofficeControl?: (req: unknown) => void }).__genofficeControl
        ctl?.({ cmd: 'view', view: { zoom: 100 } })
      })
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
      await page.waitForTimeout(150)
    },
    async sendMenuCommand(id, payload) {
      await app.evaluate(
        ({ BrowserWindow }, [cmd, arg]) => {
          const win = BrowserWindow.getAllWindows()[0]
          if (arg === undefined) win?.webContents.send('menu:command', cmd)
          else win?.webContents.send('menu:command', cmd, arg)
        },
        [id, payload] as const,
      )
    },
    async clickMenuItem(labelPath) {
      return app.evaluate(({ BrowserWindow, Menu }, target) => {
        const win = BrowserWindow.getAllWindows()[0]
        const walk = (items: Electron.MenuItem[], prefix = ''): Electron.MenuItem | null => {
          for (const item of items) {
            if (!item.visible || item.type === 'separator') continue
            const pathLabel = prefix ? `${prefix} > ${item.label}` : item.label
            if (pathLabel === target) return item
            if (item.submenu) {
              const found = walk(item.submenu.items, pathLabel)
              if (found) return found
            }
          }
          return null
        }
        const hit = walk(Menu.getApplicationMenu()?.items ?? [])
        if (!hit || !hit.enabled) return false
        hit.click(undefined, win, win?.webContents)
        return true
      }, labelPath)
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
                id: item.id || '',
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
      await app.evaluate(
        (_electron, [isSave, filePaths]) => {
          const s = (
            globalThis as { __compareDesktopState?: { openQueue: string[]; saveQueue: string[] } }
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
      if (!outputFile && existsSync(currentDocPath)) {
        const mtime = statSync(currentDocPath).mtimeMs
        if (mtime !== currentDocMtime) {
          currentDocMtime = mtime
          outputFile = summarizeOutputFile(currentDocPath)
        }
      }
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

export async function launchBrowserSession(
  dist: string,
  fixtures: ParityFixtures,
): Promise<ParitySession> {
  const server = await startMultiFixtureServer(dist, fixtures)
  const outDir = mkdtempSync(join(tmpdir(), 'parity-browser-'))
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

  await page.goto(
    `${server.origin}/docs.html?lang=en&file=${encodeURIComponent('/fixtures/main.docx')}`,
  )
  await waitForEditorReady(page)

  const version = `Chromium ${chrome.version()}`

  return {
    side: 'browser',
    version,
    page,
    async resetTo(fixtureKey) {
      openQueue.length = 0
      alerts.length = 0
      consoleErrors.length = 0
      sideEffects.length = 0
      browserNativeEvents.length = 0
      lastDownload = undefined
      const url = `${server.origin}/docs.html?lang=en&file=${encodeURIComponent(`/fixtures/${fixtureKey}.docx`)}`
      await page.evaluate(() => localStorage.clear()).catch(() => {})
      await page.goto(url, { waitUntil: 'domcontentloaded' })
      await waitForEditorReady(page)
      await page.evaluate(() => {
        const ctl = (window as { __genofficeControl?: (req: unknown) => void }).__genofficeControl
        ctl?.({ cmd: 'view', view: { zoom: 100 } })
      })
      await page.waitForTimeout(200)
    },
    async sendMenuCommand(id, payload) {
      const worker = page.workers().find((w) => w.url().includes('/docs.worker'))
      if (!worker) throw new Error('docs.worker not found')
      const args = payload === undefined ? [id] : [id, payload]
      await worker.evaluate(
        (cmdArgs) => postMessage({ type: 'event', channel: 'menu:command', args: cmdArgs }),
        args,
      )
    },
    async clickMenuItem(labelPath) {
      const parts = labelPath.split(' > ').map((s) => s.trim())
      const btn = page.locator('[data-application-menu]')
      if ((await btn.count()) === 0) return false
      await btn.click()
      await page.waitForTimeout(80)
      for (let i = 0; i < parts.length; i++) {
        const menu = page.locator('.co-menu').nth(i)
        const item = menu
          .locator('button')
          .filter({ hasText: new RegExp(`^${parts[i]!.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`) })
          .first()
        if ((await item.count()) === 0) {
          await page.keyboard.press('Escape')
          return false
        }
        await item.click()
        await page.waitForTimeout(80)
      }
      return true
    },
    async readMenuEntries() {
      const worker = page.workers().find((w) => w.url().includes('/docs.worker'))
      if (!worker) return []
      const btn = page.locator('[data-application-menu]')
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
        const subCount = await subMenus.count()
        if (subCount >= 2) {
          const items = await subMenus.nth(1).locator('button').all()
          for (const it of items) {
            const label = (await it.locator('span').first().innerText()).trim()
            const enabled = (await it.getAttribute('aria-disabled')) !== 'true'
            const checkedAttr = await it.getAttribute('aria-checked')
            const hasPopup = (await it.getAttribute('aria-haspopup')) === 'menu'
            if (hasPopup && enabled) {
              await it.click()
              await page.waitForTimeout(50)
              if ((await page.locator('.co-menu').count()) >= 3) {
                const subItems = await page.locator('.co-menu').nth(2).locator('button').all()
                for (const sub of subItems) {
                  const subLabel = (await sub.locator('span').first().innerText()).trim()
                  const subEnabled = (await sub.getAttribute('aria-disabled')) !== 'true'
                  const subChecked = await sub.getAttribute('aria-checked')
                  out.push({
                    id: '',
                    label: `${topLabel} > ${label} > ${subLabel}`,
                    enabled: subEnabled,
                    ...(subChecked !== null ? { checked: subChecked === 'true' } : {}),
                  })
                }
              }
            } else {
              out.push({
                id: '',
                label: `${topLabel} > ${label}`,
                enabled,
                ...(checkedAttr !== null ? { checked: checkedAttr === 'true' } : {}),
              })
            }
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
    async drainSideEffects() {
      if (pendingDownloads.length > 0) {
        await Promise.allSettled(pendingDownloads.splice(0))
      }
      const pageEvents = await page
        .evaluate(() => {
          const ev = (window as { __parityBrowserEvents?: string[] }).__parityBrowserEvents
          return ev ? ev.splice(0) : []
        })
        .catch(() => [] as string[])
      const allEffects = [...sideEffects.splice(0), ...pageEvents]
      const output = lastDownload
      lastDownload = undefined
      return {
        nativeEvents: browserNativeEvents.splice(0),
        browserAlerts: alerts.splice(0),
        sideEffects: allEffects,
        outputFile: output,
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

export async function captureSnapshot(page: Page): Promise<EditorStateSnapshot> {
  return page.evaluate(() => {
    const w = window as {
      __aidocs?: {
        editor?: {
          state: {
            doc: { toJSON(): unknown; textContent: string }
            selection: { from: number; to: number; empty: boolean; constructor?: { name?: string } }
          }
        }
        subEditor?: () => { state?: { doc?: { toJSON(): unknown } } } | null
        edited?: () => boolean
        getStatus?: () => string
      }
    }
    const ed = w.__aidocs?.editor
    const sub = w.__aidocs?.subEditor?.()
    const appEl = document.querySelector<HTMLElement>('.app')
    const workspaceEl = document.querySelector<HTMLElement>('.workspace')
    const zoomEl = document.querySelector<HTMLElement>('.doc-zoom')
    const modal = [
      ...document.querySelectorAll<HTMLElement>('.modal, [role="dialog"], dialog.co-dialog[open]'),
    ]
      .filter((el) => el.getClientRects().length > 0)
      .at(-1)
    const modalTitle = modal
      ? modal.querySelector('h1, h2, h3, .modal-title, .dialog-title')?.textContent?.trim() ||
        modal.getAttribute('aria-label') ||
        ''
      : null
    const modalButtons = modal
      ? [...modal.querySelectorAll<HTMLElement>('button')]
          .filter((b) => b.getClientRects().length > 0)
          .map((b) => b.textContent?.trim() || b.getAttribute('aria-label') || '')
          .filter(Boolean)
      : []

    const zoomClass = zoomEl?.className ?? ''
    const viewMatch = /\bview-(\w+)\b/.exec(zoomClass)
    const viewMode = viewMatch ? viewMatch[1]! : 'print'

    const openPanes = [
      '.nav-pane',
      '.styles-pane',
      '.find-panel',
      '.comments-pane',
      '.review-pane',
      '.selection-pane',
      '.citations-pane',
      '.zotero-library-pane',
      '.picture-pane-slot',
      '.pagination-preview',
    ].filter((sel) => {
      const el = document.querySelector(sel)
      return el !== null && el.getClientRects().length > 0
    })

    const activeTabEl = document.querySelector<HTMLElement>('.ribbon-tab.active')
    const toastText =
      document
        .querySelector<HTMLElement>(
          '.status-msg, .toast, .status-toast, .toast-host, [role="status"]',
        )
        ?.textContent?.trim() || ''
    const statusText = [w.__aidocs?.getStatus?.() || '', toastText]
      .filter(Boolean)
      .filter((v, i, arr) => arr.indexOf(v) === i)
      .join(' | ')

    return {
      hasDoc: Boolean(ed && document.querySelector('.ProseMirror.doc-page')),
      dirty: Boolean(w.__aidocs?.edited?.()),
      docJson: ed ? ed.state.doc.toJSON() : null,
      subDocJson: sub?.state?.doc ? sub.state.doc.toJSON() : null,
      textPreview: ed ? ed.state.doc.textContent.slice(0, 200) : '',
      selection: ed
        ? {
            from: ed.state.selection.from,
            to: ed.state.selection.to,
            empty: ed.state.selection.empty,
            type: 'selection',
          }
        : null,
      viewMode,
      zoom: zoomEl ? getComputedStyle(zoomEl).zoom : '1',
      readMode: Boolean(appEl?.classList.contains('read-mode')),
      focusMode: Boolean(appEl?.classList.contains('focus-mode')),
      darkMode: Boolean(
        workspaceEl?.classList.contains('page-dark') ||
        workspaceEl?.classList.contains('workspace-dark') ||
        document.documentElement.classList.contains('dark'),
      ),
      ruler: document.querySelectorAll('.ruler').length > 0,
      grid: Boolean(zoomEl?.classList.contains('show-grid')),
      showMarks: Boolean(zoomEl?.classList.contains('show-marks')),
      splitView: document.querySelectorAll('.split-pane').length > 0,
      ribbonCollapsed: Boolean(
        document.querySelector('.ribbon-body') === null ||
        document.querySelector('.ribbon.collapsed, .ribbon-collapsed'),
      ),
      activeTab: activeTabEl?.getAttribute('data-tab') || activeTabEl?.textContent?.trim() || '',
      openPanes,
      statusText,
      statusPage: document.querySelector('.status-page')?.textContent?.trim() || '',
      statusWordCount: document.querySelector('.status-wordcount')?.textContent?.trim() || '',
      statusTrack: document.querySelector('.status-track')?.className || '',
      modalTitle,
      modalButtons,
      modalSelector: modal ? modal.className : null,
      hasContextMenu: document.querySelectorAll('.ctx-menu').length > 0,
      tableGridlines: Boolean(zoomEl?.classList.contains('show-table-gridlines')),
      spellDisabled: localStorage.getItem('aidocs.spellcheck') === '0',
      commentCount: document.querySelectorAll('.comment-card, .margin-comment, [data-comment-id]')
        .length,
      revisionCount: document.querySelectorAll(
        '.doc-ins, .doc-del, ins[data-rev-id], del[data-rev-id], .rev-ins, .rev-del',
      ).length,
      textboxCount: document.querySelectorAll('.doc-textbox').length,
      imageCount: document.querySelectorAll('.ProseMirror img:not(.ProseMirror-separator)').length,
      chartCount: document.querySelectorAll('.doc-chart, [data-chart]').length,
      tableCount: document.querySelectorAll('.ProseMirror table').length,
      headerFooterEditing: document.querySelectorAll('.page-hf-editor').length > 0,
      drawCursor: Boolean(
        document.querySelector(
          '.draw-mode, .ink-canvas.active, .shape-draw-active, .ink-pen-slot.active',
        ) ||
        getComputedStyle(document.querySelector('.editor-scroll') || document.body).cursor ===
          'crosshair',
      ),
      appFlags: `${appEl?.className ?? ''}|${zoomEl?.className ?? ''}|${workspaceEl?.className ?? ''}|${appEl?.getAttribute('data-balloons') ?? ''}|${appEl?.hasAttribute('data-comment-cards') ? 'cards' : 'list'}|protect:${document.querySelectorAll('.protect-banner, .protection-banner').length}|ls:${Object.keys(
        localStorage,
      )
        .filter((k) => /autotext|styleSet|customTheme|theme/i.test(k))
        .sort()
        .map((k) => `${k}=${(localStorage.getItem(k) ?? '').length}`)
        .join(',')}`,
      activeControls: [
        ...document.querySelectorAll<HTMLElement>(
          '.ribbon button.active, .ribbon button[aria-pressed="true"], .autosave-toggle.on, .autosave-toggle[aria-checked="true"], .ink-pen-slot.active',
        ),
      ]
        .map((el) => el.getAttribute('data-tip') || el.textContent?.trim() || el.className)
        .sort(),
      collapsedCount: document.querySelectorAll(
        '.outline-collapsed, .heading-collapsed, .doc-heading-collapsed, [data-collapsed="true"], .outline-hidden',
      ).length,
      findCount: document.querySelector('.find-count')?.textContent?.trim() || '',
      footerText: document.querySelector('.page-hf-footer')?.textContent?.trim() || '',
      fieldCodeCount: document.querySelectorAll('.doc-field-code').length,
      modeLabel: document.querySelector('.ribbon-mode-btn')?.textContent?.trim() || '',
      spellMarkCount:
        (
          globalThis as { CSS?: { highlights?: Map<string, { size: number }> } }
        ).CSS?.highlights?.get('docs-spelling')?.size ?? 0,
    }
  })
}

export async function prepareContext(
  session: ParitySession,
  context: ContextId,
  fixtures: ParityFixtures,
): Promise<void> {
  const { page } = session
  const needsReviewed =
    context === 'comment-doc' || context === 'comment-resolved' || context === 'revision-doc'
  await session.resetTo(needsReviewed ? 'reviewed' : 'main')

  const selectTextInEditor = async (needle: string, selectWhole = false) => {
    await page.evaluate(
      ([target, whole]) => {
        const ed = (
          window as {
            __aidocs?: {
              editor?: {
                state: {
                  doc: {
                    descendants(
                      fn: (
                        node: { isText?: boolean; text?: string },
                        pos: number,
                      ) => boolean | void,
                    ): void
                  }
                }
                chain(): {
                  focus(): {
                    setTextSelection(range: { from: number; to: number } | number): {
                      run(): boolean
                    }
                  }
                }
              }
            }
          }
        ).__aidocs?.editor
        if (!ed) return
        let foundFrom = -1
        let foundTo = -1
        ed.state.doc.descendants((node, pos) => {
          if (foundFrom >= 0) return false
          if (node.isText && node.text) {
            const idx = node.text.indexOf(target)
            if (idx >= 0) {
              foundFrom = pos + idx
              foundTo = whole ? foundFrom + target.length : foundFrom + 1
              return false
            }
          }
        })
        if (foundFrom >= 0) {
          ed.chain()
            .focus()
            .setTextSelection(whole ? { from: foundFrom, to: foundTo } : foundFrom)
            .run()
        }
      },
      [needle, selectWhole] as const,
    )
    await page.waitForTimeout(100)
  }

  switch (context) {
    case 'body-caret':
      await selectTextInEditor('Hello world', false)
      break
    case 'body-selection':
      await selectTextInEditor('quick brown', true)
      break
    case 'short-selection':
      await selectTextInEditor('fo', true)
      break
    case 'cover-page':
      await selectTextInEditor('Hello world', false)
      await session.sendMenuCommand('insert-cover-page', 'classic')
      await page.waitForTimeout(250)
      break
    case 'body-two-paras':
      await page.evaluate(() => {
        const ed = (
          window as {
            __aidocs?: {
              editor?: {
                state: {
                  doc: {
                    descendants(
                      fn: (node: { isText?: boolean; text?: string }, pos: number) => void,
                    ): void
                  }
                }
                chain(): {
                  focus(): {
                    setTextSelection(range: { from: number; to: number }): { run(): boolean }
                  }
                }
              }
            }
          }
        ).__aidocs?.editor
        if (!ed) return
        let from = -1
        let to = -1
        ed.state.doc.descendants((node, pos) => {
          if (node.isText && node.text?.includes('Hello world') && from < 0) from = pos
          if (node.isText && node.text?.includes('Bravo quick second')) to = pos + node.text.length
        })
        if (from >= 0 && to > from) ed.chain().focus().setTextSelection({ from, to }).run()
      })
      await page.waitForTimeout(100)
      break
    case 'heading-caret':
      await selectTextInEditor('Alpha Heading', false)
      break
    case 'table-caret':
      await selectTextInEditor('Apples', false)
      break
    case 'table-cells':
      await selectTextInEditor('Apples', false)
      await session.sendMenuCommand('table-select-row')
      await page.waitForTimeout(150)
      break
    case 'list-caret':
      await selectTextInEditor('Bullet item one', false)
      break
    case 'picture-inline': {
      const img = page.locator('.ProseMirror img:not(.ProseMirror-separator)').first()
      if ((await img.count()) > 0) await img.click()
      await page.waitForTimeout(150)
      break
    }
    case 'picture-floating': {
      const imgs = page.locator('.ProseMirror img:not(.ProseMirror-separator)')
      const count = await imgs.count()
      if (count >= 2) await imgs.nth(1).click()
      else if (count >= 1) await imgs.first().click()
      await page.waitForTimeout(150)
      break
    }
    case 'shape-selected': {
      const box = page.locator('.doc-textbox').first()
      if ((await box.count()) > 0) await box.click()
      await page.waitForTimeout(150)
      break
    }
    case 'two-shapes-selected': {
      const boxes = page.locator('.doc-page .doc-textbox')
      if ((await boxes.count()) >= 2) {
        await boxes.nth(0).click()
        await page.waitForTimeout(100)
        await boxes.nth(1).click({ modifiers: ['Shift'] })
      }
      await page.waitForTimeout(150)
      break
    }
    case 'grouped-shape': {
      const boxes = page.locator('.doc-page .doc-textbox')
      if ((await boxes.count()) >= 2) {
        await boxes.nth(0).click()
        await page.waitForTimeout(100)
        await boxes.nth(1).click({ modifiers: ['Shift'] })
        await session.sendMenuCommand('arrange-group', 'group')
        await page.waitForTimeout(200)
      }
      break
    }
    case 'icon-selected': {
      await selectTextInEditor('Hello world', false)
      await session.sendMenuCommand('insert-icon', 'star')
      await page.waitForTimeout(250)
      const img = page.locator('.ProseMirror img:not(.ProseMirror-separator)').first()
      if ((await img.count()) > 0) await img.click()
      await page.waitForTimeout(150)
      break
    }
    case 'chart-present': {
      await selectTextInEditor('Hello world', false)
      await session.sendMenuCommand('insert-chart', 'bar')
      await page.waitForTimeout(250)
      const btn = page
        .locator('.modal:visible')
        .getByRole('button', { name: /^(Close|Insert|OK)$/i })
        .first()
      if ((await btn.count()) > 0) await btn.click()
      await page.waitForTimeout(250)
      const chart = page.locator('.doc-chart, [data-chart]').first()
      if ((await chart.count()) > 0) await chart.click().catch(() => {})
      await page.waitForTimeout(150)
      break
    }
    case 'header-editing':
      await session.sendMenuCommand('edit-header-footer', 'header')
      await page.waitForTimeout(200)
      break
    case 'comment-doc':
      await selectTextInEditor('이용료 320만 원', false)
      await session.sendMenuCommand('show-comments')
      await page.waitForTimeout(250)
      break
    case 'comment-resolved':
      await selectTextInEditor('이용료 320만 원', false)
      await session.sendMenuCommand('show-comments')
      await page.waitForTimeout(200)
      await session.sendMenuCommand('comment-resolve')
      await page.waitForTimeout(200)
      break
    case 'revision-doc':
      await page.evaluate(() => {
        const ed = (
          window as {
            __aidocs?: {
              editor?: {
                state: { doc: { content: { size: number } } }
                chain(): { focus(): { setTextSelection(pos: number): { run(): boolean } } }
              }
            }
          }
        ).__aidocs?.editor
        if (ed) ed.chain().focus().setTextSelection(1).run()
      })
      await page.waitForTimeout(200)
      break
    case 'misspelled-word':
      await selectTextInEditor('mispelled', false)
      await page.waitForTimeout(350)
      break
    case 'footnote-doc':
      await selectTextInEditor('Note reference', false)
      break
    case 'field-caret':
      await selectTextInEditor('2026-01-02', false)
      break
    case 'outline-view':
      await selectTextInEditor('Alpha Heading', false)
      await session.sendMenuCommand('view-outline')
      await page.waitForTimeout(200)
      break
    case 'split-open':
      await session.sendMenuCommand('split-view')
      await page.waitForTimeout(200)
      break
    case 'mailings-ready':
      await session.queueNativeFile('csv')
      await session.sendMenuCommand('mailings-select-recipients')
      await page.waitForTimeout(400)
      await selectTextInEditor('Hello world', false)
      break
    case 'mailings-labels':
      await session.queueNativeFile('csv')
      await session.sendMenuCommand('mailings-select-recipients')
      await page.waitForTimeout(400)
      await selectTextInEditor('Hello world', false)
      break
    case 'toc-ready':
      await selectTextInEditor('Hello world', false)
      await session.sendMenuCommand('insert-toc')
      await page.waitForTimeout(250)
      break
    case 'tof-ready':
      await selectTextInEditor('Hello world', false)
      await session.sendMenuCommand('insert-table-of-figures', 'Figure')
      await page.waitForTimeout(250)
      break
    case 'index-ready':
      await selectTextInEditor('quick', true)
      await session.sendMenuCommand('mark-index-entry')
      await page.waitForTimeout(200)
      await useOpenDialog({
        page,
        kind: 'mark-entry',
        isBrowser: session.side === 'browser',
      })
      await page.waitForTimeout(200)
      await selectTextInEditor('Bravo', false)
      await session.sendMenuCommand('insert-index')
      await page.waitForTimeout(250)
      break
    case 'toa-ready':
      await selectTextInEditor('quick', true)
      await session.sendMenuCommand('toa-mark-citation')
      await page.waitForTimeout(200)
      await useOpenDialog({
        page,
        kind: 'mark-entry',
        isBrowser: session.side === 'browser',
      })
      await page.waitForTimeout(200)
      await selectTextInEditor('Bravo', false)
      await session.sendMenuCommand('toa-insert', '1')
      await page.waitForTimeout(250)
      break
    case 'citation-ready': {
      const tab = page.locator('.ribbon-tab[data-tab="references"]').first()
      if ((await tab.count()) > 0 && !(await tab.evaluate((n) => n.classList.contains('active')))) {
        await tab.click()
        await page.waitForTimeout(150)
      }
      const citBtn = page
        .locator('button')
        .filter({ hasText: /Insert Citation/i })
        .first()
      if ((await citBtn.count()) > 0) {
        await citBtn.click()
        await page.waitForTimeout(150)
        const addBtn = page
          .locator('.layout-menu button, .rb-drop button')
          .filter({ hasText: /Add New Source/i })
          .first()
        if ((await addBtn.count()) > 0) {
          await addBtn.click()
          await page.waitForTimeout(200)
          await useOpenDialog({
            page,
            kind: 'add-source',
            isBrowser: session.side === 'browser',
          })
          await page.waitForTimeout(200)
        }
      }
      await selectTextInEditor('Hello world', false)
      break
    }
    case 'undo-ready':
      await selectTextInEditor('Hello world', false)
      await page.keyboard.type('XYZ')
      await page.waitForTimeout(150)
      break
    case 'redo-ready':
      await selectTextInEditor('Hello world', false)
      await page.keyboard.type('XYZ')
      await page.waitForTimeout(150)
      await session.sendMenuCommand('undo')
      await page.waitForTimeout(150)
      break
    case 'clipboard-text':
      await selectTextInEditor('quick brown', true)
      await page.keyboard.press('ControlOrMeta+c')
      await page.waitForTimeout(150)
      await selectTextInEditor('Bravo', false)
      break
    case 'clipboard-image': {
      const img = page.locator('.ProseMirror img:not(.ProseMirror-separator)').first()
      if ((await img.count()) > 0) {
        await img.click()
        await page.keyboard.press('ControlOrMeta+c')
        await page.waitForTimeout(200)
      }
      break
    }
    case 'hyperlink-caret':
      await selectTextInEditor('Example Link', false)
      break
    case 'custom-style-set':
      await session.sendMenuCommand('design-style-set', 'distinctive')
      await page.waitForTimeout(200)
      await session.sendMenuCommand('design-style-set-save', 'ParityTempSet')
      await page.waitForTimeout(250)
      await selectTextInEditor('Hello world', false)
      break
    case 'custom-theme': {
      await session.queueNativeFile('save-thmx')
      await session.sendMenuCommand('theme-save-current')
      await page.waitForTimeout(300)
      const saveDialog = page.locator('dialog.co-dialog[open]')
      if ((await saveDialog.count()) > 0) {
        await useOpenDialog({
          page,
          kind: 'default',
          isBrowser: session.side === 'browser',
        })
        await page.waitForTimeout(200)
      }
      break
    }
    case 'custom-list-style':
      await session.sendMenuCommand(
        'list-style-add',
        JSON.stringify({
          name: 'ParityListStyle',
          levels: [{ numFmt: 'decimal', lvlText: '%1.', start: 1 }],
        }),
      )
      await page.waitForTimeout(250)
      if ((await page.locator('.modal:visible').count()) > 0) {
        await page.keyboard.press('Escape')
        await page.waitForTimeout(150)
      }
      await selectTextInEditor('Hello world', false)
      break
    case 'find-open':
      await session.sendMenuCommand('find')
      await page.waitForTimeout(150)
      await page.locator('.find-panel input').first().fill('quick')
      await page.locator('.find-panel input').first().press('Enter')
      await page.waitForTimeout(150)
      break
    case 'section-two':
      await selectTextInEditor('Hello world', false)
      break
    case 'document-links':
      await selectTextInEditor('Hello world', false)
      break
  }
  await session.drainSideEffects()
  void fixtures
}

export interface ScreencastRecorder {
  shot(label: string): Promise<string>
  stop(): Promise<{ videoPath?: string; frames: number }>
}

export async function startScreencast(
  page: Page,
  outDir: string,
  prefix: string,
): Promise<ScreencastRecorder> {
  mkdirSync(outDir, { recursive: true })
  const framesDir = mkdtempSync(join(tmpdir(), 'parity-frames-'))
  let cdp: CDPSession | null = null
  let frameCount = 0
  try {
    cdp = await page.context().newCDPSession(page)
    cdp.on('Page.screencastFrame', (params) => {
      frameCount++
      const file = join(framesDir, `frame-${String(frameCount).padStart(5, '0')}.jpg`)
      writeFileSync(file, Buffer.from(params.data, 'base64'))
      void cdp!.send('Page.screencastFrameAck', { sessionId: params.sessionId }).catch(() => {})
    })
    await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 80, everyNthFrame: 1 })
  } catch {
    cdp = null
  }

  return {
    async shot(label) {
      const file = join(outDir, `${prefix}-${label}.png`)
      await page.screenshot({ path: file }).catch(() => {})
      return file
    },
    async stop() {
      if (cdp) {
        await cdp.send('Page.stopScreencast').catch(() => {})
        await cdp.detach().catch(() => {})
      }
      let videoPath: string | undefined
      if (frameCount > 0) {
        const mp4 = join(outDir, `${prefix}.mp4`)
        try {
          execFileSync(
            'ffmpeg',
            [
              '-y',
              '-framerate',
              '6',
              '-i',
              join(framesDir, 'frame-%05d.jpg'),
              '-vf',
              'pad=ceil(iw/2)*2:ceil(ih/2)*2',
              '-c:v',
              'libx264',
              '-pix_fmt',
              'yuv420p',
              mp4,
            ],
            { stdio: 'ignore' },
          )
          videoPath = mp4
        } catch {}
      }
      rmSync(framesDir, { recursive: true, force: true })
      return { videoPath, frames: frameCount }
    },
  }
}

export function checkDesktopBuild(checkout: string): void {
  const mainJs = join(checkout, 'apps/docs/out/main/index.js')
  if (!existsSync(mainJs)) {
    throw new Error(`${mainJs} is missing; build @genoffice/docs in GENOFFICE_DESKTOP first`)
  }
  const webDist = join(repository, 'web/dist/docs.html')
  if (!existsSync(webDist)) {
    throw new Error(`${webDist} is missing; run "cd web && npm run build" first`)
  }
}

export function readUpstreamCommit(): string {
  const info = JSON.parse(readFileSync(join(repository, 'web/upstream.json'), 'utf8')) as {
    base: string
  }
  return info.base
}
