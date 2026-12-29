import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, extname, join, resolve } from 'node:path'
import { once } from 'node:events'
import { setTimeout as sleep } from 'node:timers/promises'
import { _electron, chromium, type ElectronApplication, type Page } from '@playwright/test'
import { serve, type Connection } from './server.ts'

export const repository = resolve(import.meta.dirname, '../../..')

export type Editor = 'docs' | 'sheets' | 'slides'

export function editorFor(file: string): Editor {
  const extension = extname(file).toLowerCase()
  if (extension === '.docx') return 'docs'
  if (extension === '.xlsx') return 'sheets'
  if (extension === '.pptx') return 'slides'
  throw new Error(`unsupported file type: ${file}`)
}

export const WINDOW = { width: 1280, height: 720 }
const WINDOW_POSITION = { left: 0, top: 40 }
const OFFLINE = ['--proxy-server=127.0.0.1:9']
const COLORS_OF_PLAYWRIGHT = ['--force-color-profile=srgb']
const COLLECT_ON_REQUEST = '--js-flags=--expose-gc'
const START = join(import.meta.dirname, 'desktop-start.cjs')
const LANGUAGE = 'ko'
const SAVE_DEADLINE = 60_000
const SHEETS_READY_DEADLINE = 60_000

interface Megabytes {
  tabOrWindowAndMain: number
  everything: number
}

export interface Opened {
  page: Page
  editor: Editor
  openedAt: number
  applicationProcessId: number
  version: string
  save(): Promise<Buffer>
  megabytes(): Promise<Megabytes>
  collectGarbage(): Promise<void>
  bytesReceived(): number
  close(): Promise<void>
}

interface Conditions {
  /** Runs before the page's own code. It shares the document with that code, not its variables. */
  before?: () => void
  connection?: Connection
}

export interface Side {
  name: 'desktop' | 'browser'
  open(file: string, conditions?: Conditions): Promise<Opened>
}

function megabytesOf(pids: number[]): number {
  const unique = [...new Set(pids.filter((pid) => Number.isFinite(pid) && pid > 0))]
  if (!unique.length) return 0
  const args = unique.flatMap((pid) => ['-pid', String(pid)])
  const lines = execFileSync('top', ['-l', '1', '-stats', 'pid,mem', ...args], { encoding: 'utf8' })
    .trim()
    .split('\n')
    .slice(-unique.length)
  return lines.reduce((sum, line) => {
    const [, amount, unit] = /\s([\d.]+)([KMG])/.exec(line) ?? []
    if (!amount) throw new Error(`top gave no memory: ${line}`)
    return sum + Number(amount) * { K: 1 / 1024, M: 1, G: 1024 }[unit as 'K' | 'M' | 'G']
  }, 0)
}

const git = (checkout: string, ...args: string[]) =>
  execFileSync('git', ['-C', checkout, ...args], { encoding: 'utf8', maxBuffer: 1 << 26 }).trim()

function checkBuild(checkout: string, built: string, sources: string[]): void {
  const builtAt = statSync(join(checkout, built), { throwIfNoEntry: false })?.mtimeMs
  if (!builtAt)
    throw new Error(`${join(checkout, built)} is missing; CONTRIBUTING.md says how to build`)
  const newer = git(checkout, 'ls-files', '--', ...sources)
    .split('\n')
    .find(
      (file) => (statSync(join(checkout, file), { throwIfNoEntry: false })?.mtimeMs ?? 0) > builtAt,
    )
  if (newer) throw new Error(`${newer} is newer than ${join(checkout, built)}; build again`)
}

export function checkBuilds(
  genoffice: string,
  editors: readonly Editor[] = ['docs', 'sheets', 'slides'],
): void {
  const { base } = JSON.parse(readFileSync(join(repository, 'web/upstream.json'), 'utf8'))
  if (git(genoffice, 'rev-parse', 'HEAD') !== base)
    throw new Error(
      `${genoffice} is not at ${base}, the GenOffice commit this repository is based on`,
    )
  const changed = git(genoffice, 'status', '--porcelain', 'apps', 'packages')
  if (changed) throw new Error(`${genoffice} has changes:\n${changed}`)
  for (const editor of new Set(editors)) {
    checkBuild(genoffice, `apps/${editor}/out/main/index.js`, [
      `apps/${editor}/src`,
      'packages/*/src',
    ])
    if (editor === 'sheets')
      checkBuild(genoffice, 'apps/sheets/native/xlsx-engine/target/release/xlsx-sidecar', [
        'apps/sheets/native/xlsx-engine/src',
      ])
    checkBuild(repository, `web/dist/${editor}.html`, [
      `apps/${editor}/src`,
      'packages/*/src',
      'web/apps',
      'web/runtime',
      ':(glob)web/*.ts',
    ])
  }
}

async function openWorkbookInDesktop(
  app: ElectronApplication,
  page: Page,
  copy: string,
  before?: () => void,
): Promise<number> {
  await page.waitForSelector('canvas[id^=univer-sheet-main-canvas]', {
    timeout: SHEETS_READY_DEADLINE,
  })
  await page.waitForFunction(
    () => {
      const ready = (window as { __genofficeSpareViewReady?: () => boolean })
        .__genofficeSpareViewReady
      return ready ? ready() : Boolean((window as { __genofficeDebug?: unknown }).__genofficeDebug)
    },
    undefined,
    { timeout: SHEETS_READY_DEADLINE },
  )
  await sleep(1500)
  const previousId = await page.evaluate(() => {
    const api = (
      window as {
        __genofficeDebug?: { univerAPI?: { getActiveWorkbook(): { getId(): string } | null } }
      }
    ).__genofficeDebug?.univerAPI
    return api?.getActiveWorkbook()?.getId() ?? ''
  })
  await page.evaluate((id) => {
    ;(window as { __comparePreviousWorkbookId?: string }).__comparePreviousWorkbookId = id
  }, previousId)
  if (before) await page.evaluate(before)
  await app.evaluate(({ dialog }, filePath) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [filePath] })
  }, copy)
  const openedAt = await page.evaluate(() => performance.now())
  await app.evaluate(({ Menu }) => {
    const find = (items: Electron.MenuItem[]): Electron.MenuItem | undefined => {
      for (const item of items) {
        if (item.accelerator === 'CmdOrCtrl+O') return item
        const nested = item.submenu && find(item.submenu.items)
        if (nested) return nested
      }
      return undefined
    }
    const open = find(Menu.getApplicationMenu()?.items ?? [])
    if (!open) throw new Error('CmdOrCtrl+O menu item not found')
    open.click()
  })
  return openedAt
}

export const desktop = (checkout: string): Side => ({
  name: 'desktop',
  async open(file, { before } = {}) {
    const editor = editorFor(file)
    const main = join(checkout, `apps/${editor}`)
    const folder = mkdtempSync(join(tmpdir(), `compare-desktop-${editor}-`))
    const copy = join(folder, basename(file))
    copyFileSync(file, copy)
    writeFileSync(join(folder, 'app-settings.json'), JSON.stringify({ showAiSidebar: false }))
    const preload = before && editor !== 'sheets' ? join(folder, 'before.cjs') : undefined
    if (preload && before) writeFileSync(preload, `(${before})()`)
    const { ELECTRON_RUN_AS_NODE: _, ...environment } = process.env
    const fileArgs = editor === 'sheets' ? [] : [copy]
    const app = await _electron.launch({
      executablePath: join(
        checkout,
        'node_modules/electron/dist',
        readFileSync(join(checkout, 'node_modules/electron/path.txt'), 'utf8'),
      ),
      args: [
        '-r',
        START,
        main,
        ...OFFLINE,
        ...COLORS_OF_PLAYWRIGHT,
        COLLECT_ON_REQUEST,
        ...fileArgs,
      ],
      env: {
        ...environment,
        AI_OFFICE_USER_DATA: folder,
        GENOFFICE_USER_DATA: folder,
        GENOFFICE_LANG: LANGUAGE,
        GENOFFICE_DEBUG_HOOKS: '1',
        COMPARE_START: JSON.stringify({ ...WINDOW, ...WINDOW_POSITION, preload }),
      },
    })
    const close = async () => {
      const electron = app.process()
      if (electron.signalCode === null && electron.exitCode === null) {
        const exited = once(electron, 'exit')
        electron.kill('SIGKILL')
        await exited
      }
      rmSync(folder, { recursive: true, force: true, maxRetries: 5 })
    }
    try {
      const page = await app.firstWindow()
      const cdp = await page.context().newCDPSession(page)
      const mainPid = app.process().pid!
      const openedAt =
        editor === 'sheets' ? await openWorkbookInDesktop(app, page, copy, before) : 0
      return {
        page,
        editor,
        openedAt,
        applicationProcessId: mainPid,
        version: await page.evaluate(
          () => `Electron, Chromium ${/Chrome\/(\S+)/.exec(navigator.userAgent)![1]}`,
        ),
        async save() {
          const { mtimeMs } = statSync(copy)
          if (editor === 'docs') await page.keyboard.press('ControlOrMeta+s')
          else
            await page
              .getByRole('button', { name: /^저장 ?\(/ })
              .first()
              .click()
          const deadline = Date.now() + SAVE_DEADLINE
          while (statSync(copy).mtimeMs === mtimeMs) {
            if (Date.now() > deadline) throw new Error('the desktop application did not save')
            await sleep(2)
          }
          return readFileSync(copy)
        },
        async megabytes() {
          const children = (...filter: string[]) => {
            try {
              return execFileSync('pgrep', ['-P', String(mainPid), ...filter], { encoding: 'utf8' })
                .trim()
                .split('\n')
                .filter(Boolean)
                .map(Number)
            } catch {
              return []
            }
          }
          const sidecar = editor === 'sheets' ? children('-f', 'xlsx-sidecar') : []
          return {
            tabOrWindowAndMain: megabytesOf([
              mainPid,
              ...children('-f', 'type=renderer'),
              ...sidecar,
            ]),
            everything: megabytesOf([mainPid, ...children()]),
          }
        },
        async collectGarbage() {
          await cdp.send('HeapProfiler.collectGarbage')
          await page.waitForTimeout(200)
          await cdp.send('HeapProfiler.collectGarbage')
          await app.evaluate(() => void setTimeout(globalThis.gc!))
        },
        bytesReceived: () => 0,
        close,
      }
    } catch (error) {
      await close()
      throw error
    }
  },
})

export const browser = (dist: string): Side => ({
  name: 'browser',
  async open(file, { before, connection } = {}) {
    const editor = editorFor(file)
    const server = await serve(dist, file, connection)
    const chrome = await chromium.launch({
      channel: process.env.BROWSER_CHANNEL,
      headless: false,
      args: [
        `--window-position=${WINDOW_POSITION.left},${WINDOW_POSITION.top}`,
        `--window-size=${WINDOW.width},${WINDOW.height + 100}`,
        COLLECT_ON_REQUEST,
      ],
    })
    const close = async () => {
      await chrome.close()
      server.close()
    }
    try {
      const context = await chrome.newContext({ viewport: null, acceptDownloads: true })
      const page = await context.newPage()
      const cdp = await context.newCDPSession(page)
      const system = await chrome.newBrowserCDPSession()
      const processes = async () => (await system.send('SystemInfo.getProcessInfo')).processInfo
      await fitWindow(page, cdp)
      await page.addInitScript(() => {
        ;(window as { __genofficeDebugHooks?: boolean }).__genofficeDebugHooks = true
      })
      if (before) await page.addInitScript(before)
      await page.goto(`${server.origin}/${editor}.html?lang=${LANGUAGE}&file=${server.document}`)
      return {
        page,
        editor,
        openedAt: 0,
        applicationProcessId: (await processes()).find(({ type }) => type === 'browser')!.id,
        version: `Chromium ${chrome.version()}`,
        async save() {
          const trigger =
            editor === 'docs'
              ? () => page.keyboard.press('ControlOrMeta+s')
              : () =>
                  page
                    .getByRole('button', { name: /^저장 ?\(/ })
                    .first()
                    .click()
          const [download] = await Promise.all([
            page.waitForEvent('download', { timeout: SAVE_DEADLINE }),
            trigger(),
          ])
          return readFileSync(await download.path())
        },
        async megabytes() {
          const all = await processes()
          const tabs = all.filter(({ type }) => type === 'renderer')
          return {
            tabOrWindowAndMain: Math.max(...tabs.map(({ id }) => megabytesOf([id]))),
            everything: megabytesOf(all.map(({ id }) => id)),
          }
        },
        async collectGarbage() {
          await cdp.send('HeapProfiler.collectGarbage')
          await page.waitForTimeout(200)
          await cdp.send('HeapProfiler.collectGarbage')
          for (const worker of page.workers()) await worker.evaluate(() => globalThis.gc!())
        },
        bytesReceived: server.bytesSent,
        close,
      }
    } catch (error) {
      await close()
      throw error
    }
  },
})

async function fitWindow(
  page: Page,
  cdp: Awaited<ReturnType<ReturnType<Page['context']>['newCDPSession']>>,
): Promise<void> {
  const { windowId, bounds } = await cdp.send('Browser.getWindowForTarget')
  const inside = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }))
  await cdp.send('Browser.setWindowBounds', {
    windowId,
    bounds: {
      ...WINDOW_POSITION,
      width: bounds.width! + WINDOW.width - inside.width,
      height: bounds.height! + WINDOW.height - inside.height,
    },
  })
  await page.waitForFunction(
    ({ width, height }) => innerWidth === width && innerHeight === height,
    WINDOW,
  )
}
