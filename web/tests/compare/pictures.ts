import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Page } from '@playwright/test'
import pixelmatch from 'pixelmatch'
import { PNG } from 'pngjs'
import type { Sheet } from './layout.ts'

/** Leaves room for the ribbon, a side panel and the comments, so that both sides show the page at 100%. */
const CANVAS = { width: 1800, height: 1400 }
const AROUND_THE_PAPER = { width: 1000, height: 300 }

export async function enlargeCanvas(page: Page, sheets: Sheet[] = []): Promise<void> {
  const size = (side: 'width' | 'height') =>
    Math.max(
      CANVAS[side],
      ...sheets.map((sheet) => Math.ceil(sheet[side]) + AROUND_THE_PAPER[side]),
    )
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width: size('width'),
    height: size('height'),
    deviceScaleFactor: 1,
    mobile: false,
  })
}

/** The picture of every paper, one CSS pixel to one pixel. */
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

/** Writes both pictures and their difference, and returns the share of pixels that differ. */
export function comparePictures(
  desktop: Buffer | undefined,
  browser: Buffer | undefined,
  folder: string,
  page: number,
): number {
  const name = `page-${String(page).padStart(3, '0')}`
  if (desktop) writeFileSync(join(folder, `${name}-desktop.png`), desktop)
  if (browser) writeFileSync(join(folder, `${name}-browser.png`), browser)
  if (!desktop || !browser) return 1
  const [a, b] = [PNG.sync.read(desktop), PNG.sync.read(browser)]
  if (a.width !== b.width || a.height !== b.height) return 1
  const difference = new PNG({ width: a.width, height: a.height })
  const count = pixelmatch(a.data, b.data, difference.data, a.width, a.height, { includeAA: true })
  writeFileSync(join(folder, `${name}-difference.png`), PNG.sync.write(difference))
  return count / (a.width * a.height)
}
