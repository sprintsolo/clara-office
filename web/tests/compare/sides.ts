import { execFileSync } from 'node:child_process'
import {
  copyFileSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { _electron, chromium, type Page } from '@playwright/test'
import { serve, type Line } from './server.ts'

export const repository = resolve(import.meta.dirname, '../../..')

/** The size of what both windows show, in CSS pixels. It fits the screen of a small notebook. */
export const WINDOW = { width: 1280, height: 720 }
const OFFLINE = ['--proxy-server=127.0.0.1:9']
const COLORS_OF_PLAYWRIGHT = ['--force-color-profile=srgb']
const COLLECT_ON_REQUEST = '--js-flags=--expose-gc'
const START = join(import.meta.dirname, 'desktop-start.cjs')
const LANGUAGE = 'ko'
const SAVE_DEADLINE = 60_000

export interface Opened {
  page: Page
  version: string
  /** Presses the shortcut and waits until the whole file is on the disk. */
  save(): Promise<Buffer>
  /** What the operating system counts for the processes that hold the document. */
  megabytes(): Promise<number>
  /** Collects the garbage of the page and of the code behind it. */
  collectGarbage(): Promise<void>
  bytesReceived(): number
  close(): Promise<void>
}

export interface Conditions {
  /** Runs before the page's own code. It shares the document with that code, not its variables. */
  before?: () => void
  line?: Line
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

/** A desktop application of another version would be compared with an editor it is not. */
export function checkCommit(checkout: string): void {
  const git = (...args: string[]) =>
    execFileSync('git', ['-C', checkout, ...args], { encoding: 'utf8' }).trim()
  const { base } = JSON.parse(readFileSync(join(repository, 'web/upstream.json'), 'utf8'))
  if (git('rev-parse', 'HEAD') !== base)
    throw new Error(
      `${checkout} is not at ${base}, the GenOffice commit this repository is based on`,
    )
  const changed = git('status', '--porcelain', 'apps', 'packages')
  if (changed) throw new Error(`${checkout} has changes:\n${changed}`)
}

export const desktop = (checkout: string): Side => ({
  name: 'desktop',
  async open(file, { before } = {}) {
    const main = join(checkout, 'apps/docs')
    if (!existsSync(join(main, 'out/main/index.js')))
      throw new Error(`${main} is not built; CONTRIBUTING.md says how`)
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
      app.process().kill('SIGKILL')
      await sleep(200)
      rmSync(folder, { recursive: true, force: true, maxRetries: 5 })
    }
    try {
      const page = await app.firstWindow()
      return {
        page,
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
          const main = app.process().pid!
          const renderers = execFileSync('pgrep', ['-P', String(main), '-f', 'type=renderer'], {
            encoding: 'utf8',
          })
          return megabytesOf([main, ...renderers.trim().split('\n').map(Number)])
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
  async open(file, { before, line } = {}) {
    if (!existsSync(join(dist, 'docs.html'))) throw new Error(`${dist} is not built`)
    const server = await serve(dist, file, line)
    const chrome = await chromium.launch({
      channel: process.env.BROWSER_CHANNEL,
      headless: false,
      args: [`--window-size=${WINDOW.width},${WINDOW.height + 100}`, COLLECT_ON_REQUEST],
      // With these a covered window counts as visible.
      ignoreDefaultArgs: [
        '--disable-backgrounding-occluded-windows',
        '--disable-renderer-backgrounding',
      ],
    })
    const close = async () => {
      await chrome.close()
      server.close()
    }
    try {
      const context = await chrome.newContext({ viewport: null, acceptDownloads: true })
      const page = await context.newPage()
      const system = await chrome.newBrowserCDPSession()
      await fitWindow(page)
      if (before) await page.addInitScript(before)
      await page.goto(`${server.origin}/docs.html?lang=${LANGUAGE}&file=${server.document}`)
      return {
        page,
        version: `Chromium ${chrome.version()}`,
        async save() {
          const [download] = await Promise.all([
            page.waitForEvent('download', { timeout: SAVE_DEADLINE }),
            page.keyboard.press('ControlOrMeta+s'),
          ])
          return readFileSync(await download.path())
        },
        async megabytes() {
          const { processInfo } = await system.send('SystemInfo.getProcessInfo')
          const tabs = processInfo.filter(({ type }) => type === 'renderer')
          return Math.max(...tabs.map(({ id }) => megabytesOf([id])))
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
