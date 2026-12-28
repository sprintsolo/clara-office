import { execFile } from 'node:child_process'
import { readFileSync, statSync } from 'node:fs'
import type { Page } from '@playwright/test'
import { strFromU8, unzipSync } from 'fflate'
import { settleDeck, type SlidesWindow } from './deck.ts'
import { goToFirstParagraph, settle, type EditorWindow } from './layout.ts'
import { editorFor, WINDOW, type Editor, type Opened, type Side } from './sides.ts'
import { installLongTaskObserver, settleWorkbook, type SheetsWindow } from './workbook.ts'

const LETTERS = 'typing forty letters into a real document'
const BETWEEN_KEYS = 70
const WHEEL = { by: 900, every: 33 }
const LONG_USE = { letters: 2000, saves: 20, checkpoints: 4 }
const CONNECTION = { megabitsPerSecond: 50 }
const NO_MORE_BYTES_FOR = 3000

export interface Description {
  what: string
  unit: 'ms' | 'MB' | '%'
  negligible?: number
  explains?: true
}
/** Event Timing rounds to 8 ms, and a pause is a number of frames. */
const STEP = 8

export const MEASURES = {
  firstParagraph: { what: 'First paragraph', unit: 'ms' },
  allPages: { what: 'All pages laid out', unit: 'ms' },
  opened: { what: 'Opened and shown', unit: 'ms' },
  quiet: { what: 'Settled after opening', unit: 'ms', explains: true },
  longestPause: { what: 'Longest pause', unit: 'ms', negligible: STEP },
  key: { what: 'Key press to screen, 95th percentile', unit: 'ms', negligible: STEP },
  slideTyping: { what: 'Typing on a slide, 95th percentile', unit: 'ms', negligible: STEP },
  scrollUntouched: {
    what: 'Longest pause, scrolling: nothing typed',
    unit: 'ms',
    negligible: STEP,
  },
  scrollTyped: {
    what: 'Longest pause, scrolling: right after typing',
    unit: 'ms',
    negligible: STEP,
  },
  scrollLaidOut: {
    what: 'Longest pause, scrolling: pages laid out again',
    unit: 'ms',
    negligible: STEP,
  },
  scroll: { what: 'Scrolling frame time, 95th percentile', unit: 'ms', explains: true },
  save: { what: 'Saving, until the file is on the disk', unit: 'ms' },
  memory: { what: 'Memory: tab, or window and main process', unit: 'MB' },
  memoryOfEverything: { what: 'Memory: every process', unit: 'MB', explains: true },
  growthLate: {
    what: 'After long use, second half after garbage collection',
    unit: 'MB',
  },
  growthCollected: {
    what: 'After long use, total after garbage collection',
    unit: 'MB',
    explains: true,
  },
  growth: { what: 'Growth in memory after long use', unit: '%', explains: true },
  growthInMegabytes: { what: 'The same in megabytes', unit: 'MB', explains: true },
  firstParagraphOverLine: {
    what: `First paragraph over ${CONNECTION.megabitsPerSecond} Mbps`,
    unit: 'ms',
  },
  openedOverLine: {
    what: `Opened over ${CONNECTION.megabitsPerSecond} Mbps`,
    unit: 'ms',
    explains: true,
  },
  download: { what: 'First download', unit: 'MB' },
} satisfies Record<string, Description>

export type Measure = keyof typeof MEASURES

export interface Measured extends Partial<Record<Measure, number>> {
  editor?: Editor
  pages?: number
  rich?: boolean
  cells?: number
  formulas?: number
  slides?: number
  fileMegabytes?: number
  devicePixelRatio?: number
  collectedSeries?: number[]
}

declare global {
  interface Window {
    compareFrames?: number[]
    compareKeys?: number[]
    compareSettled?: number
  }
}

function markFirstParagraph() {
  const look = () => {
    const paragraphs = document.querySelectorAll(
      '.editor-scroll:not(.start-screen-host) .ProseMirror p',
    )
    if ([...paragraphs].some((paragraph) => paragraph.textContent!.trim()))
      requestAnimationFrame(() => performance.mark('first paragraph'))
    else requestAnimationFrame(look)
  }
  requestAnimationFrame(look)
}

function markDeckOpened() {
  const look = () => {
    const stage = document.querySelector('.stage-rel canvas')
    const thumbs = document.querySelectorAll('.thumb').length
    if (stage && thumbs > 0) requestAnimationFrame(() => performance.mark('deck opened'))
    else requestAnimationFrame(look)
  }
  requestAnimationFrame(look)
}

const watchPage = (page: Page) =>
  page.evaluate(() => {
    const look = () => {
      const shown = performance.getEntriesByName('first paragraph').length
      if (shown && (window as EditorWindow).__aidocs?.pagesSettled())
        window.compareSettled = performance.now()
      else requestAnimationFrame(look)
    }
    look()
  })

const firstParagraphOf = async (page: Page): Promise<number> => {
  const at = await page.evaluate(
    () => performance.getEntriesByName('first paragraph')[0]?.startTime,
  )
  if (at === undefined) throw new Error('the document has no text to wait for')
  return at
}

const percentile = (values: number[], share: number) => {
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.min(sorted.length - 1, Math.floor(share * sorted.length))]!
}

/**
 * Asks macOS, because a covered page still says that it is visible. A page that is not on the
 * screen skips work and measures faster than it is.
 */
function watchFront({ applicationProcessId }: Opened): () => void {
  let other: string | undefined
  const look = () =>
    execFile('sh', ['-c', 'lsappinfo info -only pid,name "$(lsappinfo front)"'], (_, front) => {
      const [, name = 'nothing', id] = /"(.*?)".* pid = (\d+)/s.exec(front) ?? []
      if (Number(id) !== applicationProcessId) other ??= name
    })
  look()
  const timer = setInterval(look, 1000).unref()
  return () => {
    clearInterval(timer)
    if (other !== undefined) throw new Error(`${other} was in front of the window`)
  }
}

async function checkWindow(page: Page, frames?: number[]): Promise<void> {
  const seen = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }))
  if (seen.width !== WINDOW.width || seen.height !== WINDOW.height)
    throw new Error(`the window shows ${seen.width} x ${seen.height}`)
  if (frames?.length) {
    const usual = percentile(frames, 0.5)
    if (usual > 18) throw new Error(`a frame usually took ${usual.toFixed(1)} ms`)
  }
}

async function startKeyObserver(page: Page): Promise<void> {
  await page.evaluate(() => {
    window.compareKeys = []
    new PerformanceObserver((list) => {
      for (const { name, duration } of list.getEntries())
        if (name === 'keydown') window.compareKeys!.push(duration)
    }).observe({ type: 'event', durationThreshold: 16 } as PerformanceObserverInit)
  })
}

async function keyPercentile(page: Page, presses: number): Promise<number> {
  await page.waitForTimeout(300)
  const slow = await page.evaluate(() => window.compareKeys ?? [])
  const quick = Array<number>(Math.max(0, presses - slow.length)).fill(8)
  return percentile([...slow, ...quick], 0.95)
}

async function typeWord(page: Page): Promise<number> {
  await startKeyObserver(page)
  for (const letter of LETTERS) {
    await page.keyboard.press(letter === ' ' ? 'Space' : letter)
    await page.waitForTimeout(BETWEEN_KEYS)
  }
  const { slow, arrived } = await page.evaluate((letters) => {
    const text = document.querySelector('.ProseMirror')!.textContent!
    return { slow: window.compareKeys!, arrived: text.includes(letters) }
  }, LETTERS)
  if (!arrived || !slow.length) throw new Error('the typed letters did not reach the page')
  const quick = Array<number>(Math.max(0, LETTERS.length - slow.length)).fill(16)
  return percentile([...slow, ...quick], 0.95)
}

async function scrollToEnd(page: Page): Promise<number[]> {
  await page.mouse.move(WINDOW.width * 0.7, WINDOW.height * 0.6)
  const turns = await page.evaluate((by) => {
    const { scrollHeight, scrollTop, clientHeight } = document.querySelector('.editor-scroll')!
    window.compareFrames = []
    let last = performance.now()
    const count = (now: number) => {
      window.compareFrames?.push(now - last)
      last = now
      if (window.compareFrames) requestAnimationFrame(count)
    }
    requestAnimationFrame(count)
    return Math.max(10, Math.ceil((scrollHeight - scrollTop - clientHeight) / by))
  }, WHEEL.by)
  for (let turn = 0; turn < turns; turn++) {
    await page.mouse.wheel(0, WHEEL.by)
    await page.waitForTimeout(WHEEL.every)
  }
  return page.evaluate(() => {
    const frames = window.compareFrames!.slice(2)
    window.compareFrames = undefined
    const { scrollHeight, scrollTop, clientHeight } = document.querySelector('.editor-scroll')!
    if (scrollHeight - scrollTop - clientHeight > 200) throw new Error('the end was not reached')
    return frames
  })
}

const scrollToStart = (page: Page) =>
  page.evaluate(() => void (document.querySelector('.editor-scroll')!.scrollTop = 0))

async function runLongUse(
  opened: Opened,
  editStep: (turn: number, chunk: string) => Promise<void>,
  settleAfterSave?: () => Promise<void>,
): Promise<Measured> {
  const { page, save, megabytes, collectGarbage } = opened
  const collect = async () => {
    if (settleAfterSave) await settleAfterSave()
    else await page.waitForTimeout(1500)
    await collectGarbage()
    await page.waitForTimeout(500)
    return (await megabytes()).tabOrWindowAndMain
  }
  const start = (await megabytes()).tabOrWindowAndMain
  const series = [await collect()]
  const letters = LETTERS.replaceAll(' ', '').repeat(LONG_USE.letters)
  const each = LONG_USE.letters / LONG_USE.saves
  const every = LONG_USE.saves / LONG_USE.checkpoints
  for (let turn = 0; turn < LONG_USE.saves; turn++) {
    await editStep(turn, `${letters.slice(turn * each, (turn + 1) * each - 1)} `)
    await save()
    if ((turn + 1) % every === 0) series.push(await collect())
  }
  await page.waitForTimeout(1500)
  const end = (await megabytes()).tabOrWindowAndMain
  const mid = series[Math.floor(series.length / 2)]!
  const last = series.at(-1)!
  return {
    collectedSeries: series.map((value) => Number(value.toFixed(1))),
    growthLate: last - mid,
    growthCollected: last - series[0]!,
    growth: (end / start - 1) * 100,
    growthInMegabytes: end - start,
  }
}

async function measureWord(side: Side, file: string, longUse: boolean): Promise<Measured> {
  const opened = await side.open(file, { before: markFirstParagraph })
  const { page } = opened
  const checkFront = watchFront(opened)
  try {
    await watchPage(page)
    const outcome = await settle(page)
    if (!outcome.opened) throw new Error(outcome.shows)
    const firstParagraph = await firstParagraphOf(page)
    const { pages, rich, devicePixelRatio, allPages } = await page.evaluate(() => ({
      pages: (window as EditorWindow).__pageDebug!.pageCuts.length,
      rich: document.querySelectorAll('.ProseMirror img, .ProseMirror table').length > 0,
      devicePixelRatio: window.devicePixelRatio,
      allPages: window.compareSettled,
    }))

    const untouched = await scrollToEnd(page)
    await scrollToStart(page)
    await goToFirstParagraph(page)
    await page.waitForTimeout(1000)
    const key = await typeWord(page)
    const typed = await scrollToEnd(page)
    await settle(page)
    await scrollToStart(page)
    await page.waitForTimeout(500)
    const laidOut = await scrollToEnd(page)

    const start = performance.now()
    await opened.save()
    const save = performance.now() - start
    await page.waitForTimeout(1500)
    const { tabOrWindowAndMain, everything } = await opened.megabytes()
    const grown = longUse
      ? await (async () => {
          await goToFirstParagraph(page)
          return runLongUse(
            opened,
            async (_, chunk) => {
              await page.keyboard.type(chunk)
            },
            async () => {
              await page.waitForTimeout(1500)
              await settle(page)
            },
          )
        })()
      : {}
    await checkWindow(page, untouched)
    checkFront()
    return {
      editor: 'docs',
      pages,
      rich,
      devicePixelRatio,
      firstParagraph,
      allPages,
      key,
      scrollUntouched: Math.max(...untouched),
      scrollTyped: Math.max(...typed),
      scrollLaidOut: Math.max(...laidOut),
      save,
      memory: tabOrWindowAndMain,
      memoryOfEverything: everything,
      ...grown,
    }
  } finally {
    await opened.close()
  }
}

function countWorkbookXml(file: string): { cells: number; formulas: number } {
  const parts = unzipSync(readFileSync(file))
  let cells = 0
  let formulas = 0
  for (const [name, bytes] of Object.entries(parts)) {
    if (!/^xl\/worksheets\/sheet\d+\.xml$/.test(name)) continue
    const xml = strFromU8(bytes)
    for (let i = xml.indexOf('<c '); i !== -1; i = xml.indexOf('<c ', i + 3)) cells++
    for (let i = xml.indexOf('<f'); i !== -1; i = xml.indexOf('<f', i + 2)) {
      const next = xml[i + 2]
      if (next === '>' || next === ' ' || next === '/') formulas++
    }
  }
  return { cells, formulas }
}

async function measureWorkbook(side: Side, file: string, longUse: boolean): Promise<Measured> {
  const fileMegabytes = statSync(file).size / 1e6
  const counted = countWorkbookXml(file)
  const opened = await side.open(file, { before: installLongTaskObserver })
  const { page, openedAt } = opened
  const checkFront = watchFront(opened)
  try {
    await page.waitForFunction(
      () => {
        const win = window as unknown as SheetsWindow
        const book = win.__genofficeDebug?.univerAPI?.getActiveWorkbook()
        const prev = win.__comparePreviousWorkbookId || 'new-workbook'
        return Boolean(book && book.getId() !== prev && book.getSheets().length > 0)
      },
      undefined,
      { timeout: 240_000 },
    )
    const shownAt = await page.evaluate(() => performance.now())
    const outcome = await settleWorkbook(page, openedAt, 240_000)
    if (!outcome.opened) throw new Error(outcome.shows)
    const quietAt = await page.evaluate((at) => {
      const tasks = (window as unknown as SheetsWindow).__compareLongTasks ?? []
      return Math.max(at, ...tasks.map(([s, d]) => s + d))
    }, shownAt)

    const devicePixelRatio = await page.evaluate(() => window.devicePixelRatio)
    const meta = { ...counted, devicePixelRatio }

    await page
      .locator('canvas[id^=univer-sheet-main-canvas]')
      .click({ position: { x: 260, y: 160 } })
    await startKeyObserver(page)
    let presses = 0
    for (let i = 0; i < 8; i++) {
      await page.evaluate((row) => {
        const sheet = (window as unknown as SheetsWindow)
          .__genofficeDebug!.univerAPI!.getActiveWorkbook()!
          .getSheets()[0]!
        sheet.getRange(`A${row}`).activate()
      }, i + 1)
      for (const ch of '123') {
        presses++
        await page.keyboard.press(ch)
        await page.waitForTimeout(60)
      }
      presses++
      await page.keyboard.press('Enter')
      await page.waitForTimeout(150)
    }
    const key = await keyPercentile(page, presses)

    if (meta.formulas >= 1000) {
      await page.evaluate(() => {
        const sheet = (window as unknown as SheetsWindow)
          .__genofficeDebug!.univerAPI!.getActiveWorkbook()!
          .getSheets()[0]!
        sheet.getRange('B1').activate()
      })
      await page.keyboard.type('777')
      await page.keyboard.press('Enter')
      const editMark = await page.evaluate(() => performance.now())
      await settleWorkbook(page, editMark, 240_000)
    }

    await page.mouse.move(WINDOW.width * 0.5, WINDOW.height * 0.6)
    await page.evaluate(() => {
      window.compareFrames = []
      let last = performance.now()
      const step = (now: number) => {
        window.compareFrames?.push(now - last)
        last = now
        if (window.compareFrames) requestAnimationFrame(step)
      }
      requestAnimationFrame(step)
    })
    for (let i = 0; i < 40; i++) {
      await page.mouse.wheel(0, 700)
      await page.waitForTimeout(33)
    }
    const frames = await page.evaluate(() => {
      const list = window.compareFrames?.slice(2) ?? []
      window.compareFrames = undefined
      return list
    })

    const saveStart = performance.now()
    await opened.save()
    const save = performance.now() - saveStart
    await page.waitForTimeout(1500)
    const { tabOrWindowAndMain, everything } = await opened.megabytes()

    const longestPause = await page.evaluate((from) => {
      const tasks = ((window as unknown as SheetsWindow).__compareLongTasks ?? []).filter(
        ([start]) => start >= from,
      )
      return Math.max(0, ...tasks.map(([, duration]) => duration))
    }, openedAt)

    const grown = longUse
      ? await (async () => {
          await page.evaluate(() => {
            const sheet = (window as unknown as SheetsWindow)
              .__genofficeDebug!.univerAPI!.getActiveWorkbook()!
              .getSheets()[0]!
            sheet.scrollToCell?.(0, 0)
          })
          const scrolledAt = await page.evaluate(() => performance.now())
          await settleWorkbook(page, scrolledAt, 30_000)
          return runLongUse(opened, async (turn, chunk) => {
            await page
              .locator('canvas[id^=univer-sheet-main-canvas]')
              .click({ position: { x: 260, y: 160 } })
            await page.evaluate(
              (row) => {
                const sheet = (window as unknown as SheetsWindow)
                  .__genofficeDebug!.univerAPI!.getActiveWorkbook()!
                  .getSheets()[0]!
                sheet.scrollToCell?.(0, 0)
                sheet.getRange(`G${row}`).activate()
              },
              (turn % 20) + 1,
            )
            await page.keyboard.type(`${turn}:${chunk.slice(0, 40)}`)
            await page.keyboard.press('Enter')
            await page.waitForFunction(() => {
              const buttons = [...document.querySelectorAll<HTMLButtonElement>('button')]
              const save = buttons.find((b) =>
                /^저장 ?\(/.test(
                  b.getAttribute('aria-label') || b.getAttribute('title') || b.innerText || '',
                ),
              )
              return Boolean(save && !save.disabled)
            })
          })
        })()
      : {}

    await checkWindow(page)
    checkFront()
    return {
      editor: 'sheets',
      cells: meta.cells,
      formulas: meta.formulas,
      fileMegabytes: Number(fileMegabytes.toFixed(2)),
      devicePixelRatio: meta.devicePixelRatio,
      opened: shownAt - openedAt,
      quiet: quietAt - openedAt,
      longestPause,
      key,
      scroll: frames.length ? percentile(frames, 0.95) : undefined,
      save,
      memory: tabOrWindowAndMain,
      memoryOfEverything: everything,
      ...grown,
    }
  } finally {
    await opened.close()
  }
}

async function openFirstSlideTitleEditor(page: Page, slideIndex = 0): Promise<void> {
  const target = await page.evaluate(async (index) => {
    const win = window as unknown as SlidesWindow
    const slides = await win.slidesApi!.getRenderSlides()
    const slide = slides[index]!
    const node = slide.nodes.find((n) => !n.decoration && n.text && n.box.w > 12 && n.box.h > 12)
    if (!node) return null
    win.__genofficeControl!({ cmd: 'goto', target: { slide: index, el: node.sourceId ?? node.id } })
    return {
      slideWidth: slide.widthPx,
      x: node.box.x + node.box.w / 2,
      y: node.box.y + node.box.h / 2,
    }
  }, slideIndex)
  if (!target) throw new Error(`the deck has no editable text box on slide ${slideIndex + 1}`)
  await page.waitForTimeout(250)
  await page.keyboard.press('Enter')
  const openedByEnter = await page
    .locator('.slide-text-editor')
    .waitFor({ state: 'visible', timeout: 1500 })
    .then(() => true)
    .catch(() => false)
  if (!openedByEnter) {
    const point = await page.evaluate(({ slideWidth, x, y }) => {
      const stage = document.querySelector<HTMLElement>('.stage-rel')!.getBoundingClientRect()
      const scale = stage.width / slideWidth
      return { x: stage.left + x * scale, y: stage.top + y * scale }
    }, target)
    await page.mouse.dblclick(point.x, point.y)
    await page.locator('.slide-text-editor').waitFor({ state: 'visible', timeout: 3000 })
  }
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.press('ArrowRight')
}

async function measureDeck(side: Side, file: string, longUse: boolean): Promise<Measured> {
  const fileMegabytes = statSync(file).size / 1e6
  const opened = await side.open(file, { before: markDeckOpened })
  const { page } = opened
  const checkFront = watchFront(opened)
  try {
    const outcome = await settleDeck(page, 180_000)
    if (!outcome.opened) throw new Error(outcome.shows)
    const meta = await page.evaluate(async () => {
      const mark = performance.getEntriesByName('deck opened')[0]?.startTime ?? performance.now()
      const slides = await (window as unknown as SlidesWindow).slidesApi!.getRenderSlides()
      return {
        opened: mark,
        slides: slides.length,
        devicePixelRatio: window.devicePixelRatio,
      }
    })

    await page.locator('.thumb').first().click()
    await startKeyObserver(page)
    let navPresses = 0
    for (let i = 0; i < 24; i++) {
      navPresses++
      await page.keyboard.press(i % 6 === 5 ? 'ArrowUp' : 'ArrowDown')
      await page.waitForTimeout(120)
    }
    const key = await keyPercentile(page, navPresses)

    await openFirstSlideTitleEditor(page)
    await startKeyObserver(page)
    for (const letter of LETTERS) {
      await page.keyboard.press(letter === ' ' ? 'Space' : letter)
      await page.waitForTimeout(BETWEEN_KEYS)
    }
    const slideTyping = await keyPercentile(page, LETTERS.length)
    await page.keyboard.press('Escape')
    await page.waitForTimeout(200)

    const saveStart = performance.now()
    await opened.save()
    const save = performance.now() - saveStart
    await page.waitForTimeout(1500)
    const { tabOrWindowAndMain, everything } = await opened.megabytes()

    const grown = longUse
      ? await runLongUse(opened, async (turn, chunk) => {
          await openFirstSlideTitleEditor(page, turn % meta.slides)
          await page.keyboard.type(chunk)
          await page.keyboard.press('Escape')
          await page.waitForTimeout(150)
        })
      : {}

    await checkWindow(page)
    checkFront()
    return {
      editor: 'slides',
      slides: meta.slides,
      fileMegabytes: Number(fileMegabytes.toFixed(2)),
      devicePixelRatio: meta.devicePixelRatio,
      opened: meta.opened,
      key,
      slideTyping,
      save,
      memory: tabOrWindowAndMain,
      memoryOfEverything: everything,
      ...grown,
    }
  } finally {
    await opened.close()
  }
}

export async function measure(side: Side, file: string, longUse: boolean): Promise<Measured> {
  const editor = editorFor(file)
  if (editor === 'docs') return measureWord(side, file, longUse)
  if (editor === 'sheets') return measureWorkbook(side, file, longUse)
  return measureDeck(side, file, longUse)
}

export async function measureDownload(side: Side, file: string): Promise<Measured> {
  const editor = editorFor(file)
  const before =
    editor === 'docs'
      ? markFirstParagraph
      : editor === 'sheets'
        ? installLongTaskObserver
        : markDeckOpened
  const opened = await side.open(file, { before, connection: CONNECTION })
  const { page, bytesReceived } = opened
  const checkFront = watchFront(opened)
  try {
    if (editor === 'docs') await settle(page)
    else if (editor === 'sheets') await settleWorkbook(page)
    else await settleDeck(page)
    for (
      let beforeBytes = 0;
      beforeBytes !== bytesReceived();
      await page.waitForTimeout(NO_MORE_BYTES_FOR)
    )
      beforeBytes = bytesReceived()
    checkFront()
    const download = bytesReceived() / 1e6
    if (editor === 'docs') return { firstParagraphOverLine: await firstParagraphOf(page), download }
    const openedOverLine = await page
      .evaluate(
        (isSlides) =>
          isSlides
            ? (performance.getEntriesByName('deck opened')[0]?.startTime ?? performance.now())
            : performance.now(),
        editor === 'slides',
      )
      .catch(() => undefined)
    return { ...(openedOverLine ? { openedOverLine } : {}), download }
  } finally {
    await opened.close()
  }
}
