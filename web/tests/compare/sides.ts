import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { once } from 'node:events'
import { setTimeout as sleep } from 'node:timers/promises'
import { _electron, chromium, type Page } from '@playwright/test'
import { serve, type Connection } from './server.ts'

export const repository = resolve(import.meta.dirname, '../../..')

/** The size of what both windows show, in CSS pixels. It fits the screen of a small notebook. */
export const WINDOW = { width: 1280, height: 720 }
const OFFLINE = ['--proxy-server=127.0.0.1:9']
const COLORS_OF_PLAYWRIGHT = ['--force-color-profile=srgb']
const COLLECT_ON_REQUEST = '--js-flags=--expose-gc'
const START = join(import.meta.dirname, 'desktop-start.cjs')
const LANGUAGE = 'ko'
const SAVE_DEADLINE = 60_000

/** As the operating system counts them. */
interface Megabytes {
  /** The tab, or the window and the main process, which does for it what a worker does in the tab. */
  document: number
  /** With the processes for drawing, for the network and for the application itself. */
  everything: number
}

export interface Opened {
  page: Page
  /** Of the application, not of the page. */
  processId: number
  version: string
  /** Presses the shortcut and waits until the whole file is on the disk. */
  save(): Promise<Buffer>
  megabytes(): Promise<Megabytes>
  /** Collects the garbage of the page and of the code behind it. */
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
  const args = pids.flatMap((pid) => ['-pid', String(pid)])
  const lines = execFileSync('top', ['-l', '1', '-stats', 'pid,mem', ...args], { encoding: 'utf8' })
    .trim()
    .split('\n')
    .slice(-pids.length)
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

/** Both have to be built from what the sources say now, and the desktop from the same GenOffice. */
export function checkBuilds(genoffice: string): void {
  const { base } = JSON.parse(readFileSync(join(repository, 'web/upstream.json'), 'utf8'))
  if (git(genoffice, 'rev-parse', 'HEAD') !== base)
    throw new Error(
      `${genoffice} is not at ${base}, the GenOffice commit this repository is based on`,
    )
  const changed = git(genoffice, 'status', '--porcelain', 'apps', 'packages')
  if (changed) throw new Error(`${genoffice} has changes:\n${changed}`)
  checkBuild(genoffice, 'apps/docs/out/main/index.js', ['apps/docs/src', 'packages/*/src'])
  checkBuild(repository, 'web/dist/docs.html', [
    'apps/docs/src',
    'packages/*/src',
    'web/apps',
    'web/runtime',
    ':(glob)web/*.ts',
  ])
}

export const desktop = (checkout: string): Side => ({
  name: 'desktop',
  async open(file, { before } = {}) {
    const main = join(checkout, 'apps/docs')
    const folder = mkdtempSync(join(tmpdir(), 'compare-desktop-'))
    const copy = join(folder, basename(file))
    copyFileSync(file, copy)
    const preload = before && join(folder, 'before.cjs')
    if (preload) writeFileSync(preload, `(${before})()`)
    const { ELECTRON_RUN_AS_NODE: _, ...environment } = process.env
    const app = await _electron.launch({
      executablePath: join(
        checkout,
        'node_modules/electron/dist',
        readFileSync(join(checkout, 'node_modules/electron/path.txt'), 'utf8'),
      ),
      args: ['-r', START, main, ...OFFLINE, ...COLORS_OF_PLAYWRIGHT, COLLECT_ON_REQUEST, copy],
      env: {
        ...environment,
        AI_OFFICE_USER_DATA: folder,
        GENOFFICE_LANG: LANGUAGE,
        COMPARE_START: JSON.stringify({ ...WINDOW, preload }),
      },
    })
    const close = async () => {
      const exited = once(app.process(), 'exit')
      app.process().kill('SIGKILL')
      await exited
      rmSync(folder, { recursive: true, force: true, maxRetries: 5 })
    }
    try {
      const page = await app.firstWindow()
      const main = app.process().pid!
      return {
        page,
        processId: main,
        version: await page.evaluate(
          () => `Electron, Chromium ${/Chrome\/(\S+)/.exec(navigator.userAgent)![1]}`,
        ),
        async save() {
          const { mtimeMs } = statSync(copy)
          await page.keyboard.press('ControlOrMeta+s')
          const deadline = Date.now() + SAVE_DEADLINE
          while (statSync(copy).mtimeMs === mtimeMs) {
            if (Date.now() > deadline) throw new Error('the desktop application did not save')
            await sleep(2)
          }
          return readFileSync(copy)
        },
        async megabytes() {
          const children = (...filter: string[]) =>
            execFileSync('pgrep', ['-P', String(main), ...filter], { encoding: 'utf8' })
              .trim()
              .split('\n')
              .map(Number)
          return {
            document: megabytesOf([main, ...children('-f', 'type=renderer')]),
            everything: megabytesOf([main, ...children()]),
          }
        },
        async collectGarbage() {
          await page.evaluate(() => globalThis.gc!())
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
    const server = await serve(dist, file, connection)
    const chrome = await chromium.launch({
      channel: process.env.BROWSER_CHANNEL,
      headless: false,
      args: [`--window-size=${WINDOW.width},${WINDOW.height + 100}`, COLLECT_ON_REQUEST],
    })
    const close = async () => {
      await chrome.close()
      server.close()
    }
    try {
      const context = await chrome.newContext({ viewport: null, acceptDownloads: true })
      const page = await context.newPage()
      const system = await chrome.newBrowserCDPSession()
      const processes = async () => (await system.send('SystemInfo.getProcessInfo')).processInfo
      await fitWindow(page)
      if (before) await page.addInitScript(before)
      await page.goto(`${server.origin}/docs.html?lang=${LANGUAGE}&file=${server.document}`)
      return {
        page,
        processId: (await processes()).find(({ type }) => type === 'browser')!.id,
        version: `Chromium ${chrome.version()}`,
        async save() {
          const [download] = await Promise.all([
            page.waitForEvent('download', { timeout: SAVE_DEADLINE }),
            page.keyboard.press('ControlOrMeta+s'),
          ])
          return readFileSync(await download.path())
        },
        async megabytes() {
          const all = await processes()
          const tabs = all.filter(({ type }) => type === 'renderer')
          return {
            document: Math.max(...tabs.map(({ id }) => megabytesOf([id]))),
            everything: megabytesOf(all.map(({ id }) => id)),
          }
        },
        async collectGarbage() {
          await page.evaluate(() => globalThis.gc!())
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

async function fitWindow(page: Page): Promise<void> {
  const cdp = await page.context().newCDPSession(page)
  const { windowId, bounds } = await cdp.send('Browser.getWindowForTarget')
  const inside = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }))
  await cdp.send('Browser.setWindowBounds', {
    windowId,
    bounds: {
      width: bounds.width! + WINDOW.width - inside.width,
      height: bounds.height! + WINDOW.height - inside.height,
    },
  })
  await page.waitForFunction(
    ({ width, height }) => innerWidth === width && innerHeight === height,
    WINDOW,
  )
}
