import type { Page } from '@playwright/test'
import type { DeckNode, DeckSlide, DeckSnapshot } from './differences.ts'
import type { Outcome } from './layout.ts'
import { enlargeCanvas } from './pictures.ts'

const DEADLINE = 90_000
const UNCHANGED_FOR = 1000
const TYPED = ' compared 비교'

interface RawText {
  lines: { runs: { text: string }[] }[]
}

interface RawNode {
  id: string
  sourceId?: string
  type: string
  decoration?: boolean
  box: { x: number; y: number; w: number; h: number }
  text?: RawText
  cells?: { text?: RawText }[]
  children?: RawNode[]
}

interface RawSlide {
  widthPx: number
  heightPx: number
  nodes: RawNode[]
}

export interface SlidesWindow {
  slidesApi?: {
    getRenderSlides(): Promise<RawSlide[]>
  }
  __genofficeControl?: (
    request:
      | { cmd: 'view'; view: { zoom: number | 'fit' } }
      | { cmd: 'goto'; target: { slide: number; el?: string } },
  ) => unknown
  __genofficeDocFontsSynced?: boolean
}

export async function settleDeck(page: Page, deadlineMs = DEADLINE): Promise<Outcome> {
  const deadline = Date.now() + deadlineMs
  let last = ''
  let since = Date.now()
  while (Date.now() < deadline) {
    const state = await page.evaluate(async () => {
      const dialog = document.querySelector<HTMLElement>('[role="dialog"], [role="alertdialog"]')
      if (dialog) return `asks ${dialog.innerText.replace(/\s+/g, ' ').trim()}`
      const win = window as unknown as SlidesWindow
      if (!win.slidesApi || !win.__genofficeControl) return ''
      if (document.fonts.status !== 'loaded' || win.__genofficeDocFontsSynced === false) return ''
      const thumbs = document.querySelectorAll('.thumb').length
      const stage = document.querySelector('.stage-rel canvas')
      if (!thumbs || !stage) return ''
      const slides = await win.slidesApi.getRenderSlides()
      if (!slides.length) return ''
      const pending = [...document.images].some((img) => !img.complete)
      if (pending) return ''
      return `ready ${slides.length} ${slides[0]!.widthPx}x${slides[0]!.heightPx}`
    })
    if (state.startsWith('asks ')) return { opened: false, shows: state.slice('asks '.length) }
    if (state !== last) {
      last = state
      since = Date.now()
    } else if (state && Date.now() - since >= UNCHANGED_FOR) {
      return { opened: true }
    }
    await page.waitForTimeout(100)
  }
  throw new Error(last ? 'the presentation kept changing' : 'the presentation did not open')
}

export async function readDeck(page: Page): Promise<DeckSnapshot> {
  const slides = await page.evaluate(async () => {
    const rawSlides = await (window as unknown as SlidesWindow).slidesApi!.getRenderSlides()
    const linesOf = (text?: RawText) =>
      text ? text.lines.map(({ runs }) => runs.map((run) => run.text).join('')) : []
    const flatten = (nodes: RawNode[], prefix = ''): DeckNode[] =>
      nodes
        .filter((node) => !node.decoration)
        .flatMap((node, index) => {
          const id = `${prefix}${node.sourceId ?? node.id ?? index}`
          const lines: string[][] = []
          if (node.text) lines.push(linesOf(node.text))
          if (node.cells) lines.push(...node.cells.map((cell) => linesOf(cell.text)))
          const current: DeckNode = {
            id,
            type: node.type,
            left: node.box.x,
            top: node.box.y,
            width: node.box.w,
            height: node.box.h,
            lines,
          }
          return node.children?.length ? [current, ...flatten(node.children, `${id}/`)] : [current]
        })
    return rawSlides.map((slide): DeckSlide => ({
      width: slide.widthPx,
      height: slide.heightPx,
      nodes: flatten(slide.nodes),
    }))
  })
  return { slides }
}

async function showSlideAt100Percent(page: Page, slideIndex: number): Promise<void> {
  await page.evaluate(async (index) => {
    const win = window as unknown as SlidesWindow
    win.__genofficeControl!({ cmd: 'goto', target: { slide: index } })
    win.__genofficeControl!({ cmd: 'view', view: { zoom: 100 } })
    await Promise.all([...document.images].map((img) => img.decode().catch(() => {})))
  }, slideIndex)
  await page.waitForFunction(
    () => {
      const stage = document.querySelector<HTMLElement>('.stage-scale')
      if (!stage) return false
      const scale = getComputedStyle(stage).transform
      return scale === 'none' || scale === 'matrix(1, 0, 0, 1, 0, 0)'
    },
    undefined,
    { timeout: 10_000 },
  )
  await page.waitForTimeout(300)
  await page.evaluate(
    () =>
      new Promise((painted) =>
        requestAnimationFrame(() => requestAnimationFrame(() => painted(0))),
      ),
  )
}

export async function deckPictures(page: Page, deck: DeckSnapshot): Promise<Buffer[]> {
  const tallest = Math.max(0, ...deck.slides.map(({ height }) => height))
  await enlargeCanvas(page, [{ left: 0, top: 0, width: 1600, height: tallest + 200 }])
  const cdp = await page.context().newCDPSession(page)
  const pictures: Buffer[] = []
  for (let index = 0; index < deck.slides.length; index++) {
    await showSlideAt100Percent(page, index)
    const clip = await page.evaluate(() => {
      const stage = document.querySelector<HTMLElement>('.stage-rel')!
      const rect = stage.getBoundingClientRect()
      return {
        x: Math.round(rect.left),
        y: Math.round(rect.top),
        width: Math.floor(rect.width),
        height: Math.floor(rect.height),
      }
    })
    const { data } = await cdp.send('Page.captureScreenshot', { clip: { ...clip, scale: 1 } })
    pictures.push(Buffer.from(data, 'base64'))
  }
  return pictures
}

function findEditableText(deck: DeckSnapshot): { slideIndex: number; node: DeckNode } | undefined {
  for (let slideIndex = 0; slideIndex < deck.slides.length; slideIndex++) {
    const candidate = deck.slides[slideIndex]!.nodes.find(
      (node) =>
        !node.id.includes('/') &&
        node.lines.length > 0 &&
        node.lines[0]!.join('').trim().length > 0 &&
        node.width > 12 &&
        node.height > 12,
    )
    if (candidate) return { slideIndex, node: candidate }
  }
  for (let slideIndex = 0; slideIndex < deck.slides.length; slideIndex++) {
    const candidate = deck.slides[slideIndex]!.nodes.find(
      (node) =>
        !node.id.includes('/') && node.lines.length > 0 && node.width > 12 && node.height > 12,
    )
    if (candidate) return { slideIndex, node: candidate }
  }
  return undefined
}

export async function editDeck(page: Page, deck: DeckSnapshot): Promise<boolean> {
  const target = findEditableText(deck)
  if (!target) {
    await showSlideAt100Percent(page, 0)
    const before = deck.slides.length
    await page
      .getByRole('button', { name: /새 슬라이드/ })
      .first()
      .click()
    await page.waitForFunction(
      (expected) => document.querySelectorAll('.thumb').length > expected,
      before,
      { timeout: 10_000 },
    )
    return true
  }
  await showSlideAt100Percent(page, target.slideIndex)
  const box = await page.evaluate(() => {
    const rect = document.querySelector<HTMLElement>('.stage-rel')!.getBoundingClientRect()
    return { left: rect.left, top: rect.top }
  })
  const points = [
    {
      x: box.left + target.node.left + target.node.width / 2,
      y: box.top + target.node.top + target.node.height / 2,
    },
    {
      x: box.left + target.node.left + Math.min(24, target.node.width / 2),
      y: box.top + target.node.top + Math.min(20, target.node.height / 2),
    },
  ]
  for (const point of points) {
    await page.mouse.dblclick(point.x, point.y)
    const open = await page
      .locator('.slide-text-editor')
      .waitFor({ state: 'visible', timeout: 2000 })
      .then(() => true)
      .catch(() => false)
    if (open) break
  }
  if (!(await page.locator('.slide-text-editor').isVisible())) return false
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.type(TYPED)
  await page.keyboard.press('Escape')
  await page.waitForTimeout(200)
  return true
}
