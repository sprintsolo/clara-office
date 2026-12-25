import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Page } from '@playwright/test'
import { PNG } from 'pngjs'
import type { Sheet } from './layout.ts'

/**
 * Wide enough for a side panel, and for tables and comments beside the page on both of its sides.
 * GenOffice fits the page to a new width by itself, so the width never changes.
 */
const CANVAS = { width: 3600, height: 1400 }
const ABOVE_AND_BELOW_THE_PAPER = 300

export async function enlargeCanvas(page: Page, sheets: Sheet[] = []): Promise<void> {
  const tallest = Math.ceil(Math.max(0, ...sheets.map(({ height }) => height)))
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width: CANVAS.width,
    height: Math.max(CANVAS.height, tallest + ABOVE_AND_BELOW_THE_PAPER),
    deviceScaleFactor: 1,
    mobile: false,
  })
}

/** The picture of every paper, in the pixels of the screen. */
export async function picturesOf(page: Page, sheets: Sheet[]): Promise<Buffer[]> {
  await enlargeCanvas(page, sheets)
  const cdp = await page.context().newCDPSession(page)
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  const pictures: Buffer[] = []
  for (const sheet of sheets) {
    const clip = await page.evaluate(async ({ left, top, width, height }) => {
      const editor = document.querySelector<HTMLElement>('.ProseMirror.doc-page')!
      const scroller = editor.closest<HTMLElement>('.editor-scroll')!
      const paper = () => editor.getBoundingClientRect()
      scroller.scrollTop += Math.round(paper().top + top - scroller.getBoundingClientRect().top - 8)
      await Promise.all([...document.images].map((image) => image.decode().catch(() => {})))
      await new Promise((painted) =>
        requestAnimationFrame(() => requestAnimationFrame(() => painted(0))),
      )
      const frame = scroller.getBoundingClientRect()
      const corner = { x: paper().left + left, y: paper().top + top }
      if (
        corner.x < frame.left ||
        corner.x + width > frame.right ||
        corner.y + height > frame.bottom
      )
        throw new Error('a page does not fit on the canvas')
      return {
        x: Math.round(paper().left + left),
        y: Math.round(paper().top + top),
        width: Math.floor(width),
        height: Math.floor(height),
      }
    }, sheet)
    const { data } = await cdp.send('Page.captureScreenshot', { clip: { ...clip, scale: 1 } })
    pictures.push(Buffer.from(data, 'base64'))
  }
  return pictures
}

/** Of 255. The photographs of the two sides differ by one or two steps after decoding. */
const SAME_COLOR = 2
/**
 * On some runs Chromium draws a few letters of a page a quarter of a pixel further on, in the
 * desktop application compared with itself too. They change by at most a quarter of black, and
 * a letter lies in up to four squares.
 */
const REDRAWN_LETTERS = { step: 64, pixels: 600, square: 32, squares: 12 }

export interface PictureDifference {
  /** Of all pixels of the page. */
  share: number
  /** Whether it is more than the desktop application differs from itself. */
  isReal: boolean
  picture?: PNG
}

export function pictureDifference(a: PNG, b: PNG): PictureDifference {
  if (a.width !== b.width || a.height !== b.height) return { share: 1, isReal: true }
  const picture = new PNG({ width: a.width, height: a.height })
  let different = 0
  const squares = new Set<number>()
  let furthest = 0
  for (let at = 0; at < a.data.length; at += 4) {
    const step = Math.max(
      Math.abs(a.data[at]! - b.data[at]!),
      Math.abs(a.data[at + 1]! - b.data[at + 1]!),
      Math.abs(a.data[at + 2]! - b.data[at + 2]!),
    )
    const faded = 200 + ((a.data[at]! + a.data[at + 1]! + a.data[at + 2]!) / 3) * 0.2
    picture.data.fill(step > SAME_COLOR ? 0 : faded, at, at + 3)
    if (step > SAME_COLOR) picture.data[at] = 255
    picture.data[at + 3] = 255
    if (step <= SAME_COLOR) continue
    different++
    const x = (at / 4) % a.width
    const y = Math.floor(at / 4 / a.width)
    squares.add(
      Math.floor(y / REDRAWN_LETTERS.square) * a.width + Math.floor(x / REDRAWN_LETTERS.square),
    )
    furthest = Math.max(furthest, step)
  }
  return {
    share: different / (a.width * a.height),
    isReal:
      furthest > REDRAWN_LETTERS.step ||
      different > REDRAWN_LETTERS.pixels ||
      squares.size > REDRAWN_LETTERS.squares,
    picture,
  }
}

/** Writes both pictures and what differs between them. */
export function comparePictures(
  desktop: Buffer | undefined,
  browser: Buffer | undefined,
  folder: string,
  page: number,
): PictureDifference {
  const name = `page-${String(page).padStart(3, '0')}`
  if (desktop) writeFileSync(join(folder, `${name}-desktop.png`), desktop)
  if (browser) writeFileSync(join(folder, `${name}-browser.png`), browser)
  if (!desktop || !browser) return { share: 1, isReal: true }
  const difference = pictureDifference(PNG.sync.read(desktop), PNG.sync.read(browser))
  if (difference.picture)
    writeFileSync(join(folder, `${name}-difference.png`), PNG.sync.write(difference.picture))
  return difference
}
