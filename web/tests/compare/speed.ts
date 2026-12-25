import { execFile } from 'node:child_process'
import type { Page } from '@playwright/test'
import { goToFirstParagraph, settle, type EditorWindow } from './layout.ts'
import { WINDOW, type Opened, type Side } from './sides.ts'

const LETTERS = 'typing forty letters into a real document'
const BETWEEN_KEYS = 70
const WHEEL = { by: 900, every: 33 }
const LONG_USE = { letters: 2000, saves: 20 }
const CONNECTION = { megabitsPerSecond: 50 }
const NO_MORE_BYTES_FOR = 3000

export interface Description {
  what: string
  unit: 'ms' | 'MB' | '%'
  /** A smaller difference between the two sides is none. */
  step?: number
  /** Helps to explain another row, and has no verdict of its own. */
  explains?: true
}
/** Event Timing rounds to 8 ms, and a pause is a number of frames. */
const STEP = 8

export const MEASURES = {
  firstParagraph: { what: 'First paragraph', unit: 'ms' },
  allPages: { what: 'All pages laid out', unit: 'ms' },
  key: { what: 'Key press to screen, 95th percentile', unit: 'ms', step: STEP },
  scrollUntouched: { what: 'Longest pause, scrolling: nothing typed', unit: 'ms', step: STEP },
  scrollTyped: { what: 'Longest pause, scrolling: right after typing', unit: 'ms', step: STEP },
  scrollLaidOut: { what: 'Longest pause, scrolling: pages laid out again', unit: 'ms', step: STEP },
  save: { what: 'Saving, until the file is on the disk', unit: 'ms' },
  memory: { what: 'Memory: tab, or window and main process', unit: 'MB' },
  memoryOfEverything: { what: 'Memory: every process', unit: 'MB', explains: true },
  growth: { what: 'Growth in memory after long use', unit: '%' },
  growthInMegabytes: { what: 'The same in megabytes', unit: 'MB', explains: true },
  growthCollected: {
    what: 'The same, garbage collected before and after',
    unit: 'MB',
    explains: true,
  },
  firstParagraphOverLine: {
    what: `First paragraph over ${CONNECTION.megabitsPerSecond} Mbps`,
    unit: 'ms',
  },
  download: { what: 'First download', unit: 'MB' },
} satisfies Record<string, Description>
export type Measure = keyof typeof MEASURES
export interface Measured extends Partial<Record<Measure, number>> {
  pages?: number
  /** Pixels of the screen for one CSS pixel. */
  scale?: number
}

declare global {
  interface Window {
    compareFrames?: number[]
    compareKeys?: number[]
    compareSettled?: number
  }
}

/** Marks the frame that shows the first text of the document. */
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
function watchFront({ processId }: Opened): () => void {
  let other: string | undefined
  const look = () =>
    execFile('sh', ['-c', 'lsappinfo info -only pid,name "$(lsappinfo front)"'], (_, front) => {
      const [, name = 'nothing', id] = /"(.*?)".* pid = (\d+)/s.exec(front) ?? []
      if (Number(id) !== processId) other ??= name
    })
  look()
  const timer = setInterval(look, 1000).unref()
  return () => {
    clearInterval(timer)
    if (other !== undefined) throw new Error(`${other} was in front of the window`)
  }
}

/** With another size or with skipped frames the two sides would not do the same work. */
async function checkWindow(page: Page, frames: number[]): Promise<void> {
  const seen = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }))
  if (seen.width !== WINDOW.width || seen.height !== WINDOW.height)
    throw new Error(`the window shows ${seen.width} x ${seen.height}`)
  const usual = percentile(frames, 0.5)
  if (usual > 18) throw new Error(`a frame usually took ${usual.toFixed(1)} ms`)
}

async function type(page: Page): Promise<number> {
  await page.evaluate(() => {
    window.compareKeys = []
    new PerformanceObserver((list) => {
      for (const { name, duration } of list.getEntries())
        if (name === 'keydown') window.compareKeys!.push(duration)
    }).observe({ type: 'event', durationThreshold: 16 } as PerformanceObserverInit)
  })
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

/** Scrolls from where it stands to the end and returns how long each frame took. */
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

async function useForLong({ page, save, megabytes, collectGarbage }: Opened): Promise<Measured> {
  const collect = async () => {
    await collectGarbage()
    await page.waitForTimeout(1500)
    return (await megabytes()).document
  }
  const start = (await megabytes()).document
  const startCollected = await collect()
  await goToFirstParagraph(page)
  const letters = LETTERS.replaceAll(' ', '').repeat(LONG_USE.letters)
  const each = LONG_USE.letters / LONG_USE.saves
  for (let turn = 0; turn < LONG_USE.saves; turn++) {
    await page.keyboard.type(`${letters.slice(turn * each, (turn + 1) * each - 1)} `)
    await save()
  }
  await page.waitForTimeout(1500)
  const end = (await megabytes()).document
  return {
    growth: (end / start - 1) * 100,
    growthInMegabytes: end - start,
    growthCollected: (await collect()) - startCollected,
  }
}

export async function measure(side: Side, file: string, longUse: boolean): Promise<Measured> {
  const opened = await side.open(file, { before: markFirstParagraph })
  const { page } = opened
  const checkFront = watchFront(opened)
  try {
    await watchPage(page)
    const outcome = await settle(page)
    if (!outcome.opened) throw new Error(outcome.shows)
    const firstParagraph = await firstParagraphOf(page)
    const { pages, scale, allPages } = await page.evaluate(() => ({
      pages: (window as EditorWindow).__pageDebug!.pageCuts.length,
      scale: devicePixelRatio,
      allPages: window.compareSettled,
    }))

    const untouched = await scrollToEnd(page)
    await scrollToStart(page)
    await goToFirstParagraph(page)
    await page.waitForTimeout(1000)
    const key = await type(page)
    const typed = await scrollToEnd(page)
    await settle(page)
    await scrollToStart(page)
    await page.waitForTimeout(500)
    const laidOut = await scrollToEnd(page)

    const start = performance.now()
    await opened.save()
    const save = performance.now() - start
    await page.waitForTimeout(1500)
    const { document, everything } = await opened.megabytes()
    const grown = longUse ? await useForLong(opened) : {}
    await checkWindow(page, untouched)
    checkFront()
    return {
      pages,
      scale,
      firstParagraph,
      allPages,
      key,
      scrollUntouched: Math.max(...untouched),
      scrollTyped: Math.max(...typed),
      scrollLaidOut: Math.max(...laidOut),
      save,
      memory: document,
      memoryOfEverything: everything,
      ...grown,
    }
  } finally {
    await opened.close()
  }
}

/** Only a browser downloads the editor. */
export async function measureDownload(side: Side, file: string): Promise<Measured> {
  const opened = await side.open(file, { before: markFirstParagraph, connection: CONNECTION })
  const { page, bytesReceived } = opened
  const checkFront = watchFront(opened)
  try {
    await settle(page)
    for (let before = 0; before !== bytesReceived(); await page.waitForTimeout(NO_MORE_BYTES_FOR))
      before = bytesReceived()
    checkFront()
    return {
      firstParagraphOverLine: await firstParagraphOf(page),
      download: bytesReceived() / 1e6,
    }
  } finally {
    await opened.close()
  }
}
