import { expect, test, type Page } from '@playwright/test'
import { PDFDocument } from 'pdf-lib'
import { open, pretendToBeOn } from './editor'
import { fillForm, goTo, GUIDE, highlight, isReady, tab, tool } from './pdf'
import { read } from './printed'

/** Chrome's `page.pdf()` takes Letter when a page names no paper. */
const A5 = { width: 420, height: 595 }
const LETTER = { width: 612, height: 792 }
type Rect = readonly [left: number, bottom: number, width: number, height: number]

const printing = (page: Page) => page.getByRole('dialog', { name: 'Print', exact: true })

/** Without a window Chrome prints nothing for `print()` and never reports the end of it. */
const holdPrinting = (page: Page) =>
  page.addInitScript(() => {
    window.print = () => document.body.setAttribute('data-printing', '')
  })

async function openA5(page: Page) {
  await holdPrinting(page)
  const pdf = await PDFDocument.load(GUIDE.bytes, { updateMetadata: false })
  for (const each of pdf.getPages())
    each.scale(A5.width / each.getWidth(), A5.height / each.getHeight())
  await open(page, 'pdf', GUIDE.name, Buffer.from(await pdf.save()), '', 'en')
  await isReady(page)
  const field = pdf.getForm().getTextField('name').acroField.getWidgets()[0]!.getRectangle()
  return [field.x, field.y, field.width, field.height] as const
}

async function startPrinting(page: Page) {
  await tab(page, 'Home')
  await tool(page, 'Print')
  await expect(printing(page)).toBeVisible()
}

async function choose(page: Page, field: string, entry: string) {
  await printing(page).getByRole('button', { name: field }).click()
  await page.getByRole('option', { name: entry, exact: true }).click()
}

async function layOut(page: Page) {
  await printing(page).getByRole('button', { name: 'Print', exact: true }).click()
  await expect(page.locator('body[data-printing]')).toHaveCount(1, { timeout: 30_000 })
  await page.evaluate(() => document.body.removeAttribute('data-printing'))
}

/** Chrome tells the page that printing is over, and the pages for it go away. */
async function printed(page: Page) {
  const { sizes, pictures } = await read(await page.pdf({ preferCSSPageSize: true }))
  await expect(page.locator('.pdf-print-root')).toHaveCount(0)
  return {
    sizes: sizes.map(({ width, height }) => ({
      width: Math.round(width),
      height: Math.round(height),
    })),
    pictures,
  }
}

const countDarkAndMarkedDots = (page: Page, number: number, rect: Rect) =>
  page
    .locator('.pdf-print-root img')
    .nth(number - 1)
    .evaluate(
      (picture: HTMLImageElement, { rect: [left, bottom, width, height], paper }) => {
        const scale = picture.naturalWidth / paper.width
        const canvas = new OffscreenCanvas(width * scale, height * scale)
        const context = canvas.getContext('2d')!
        context.drawImage(picture, -left * scale, -(paper.height - bottom - height) * scale)
        const { data } = context.getImageData(0, 0, canvas.width, canvas.height)
        let dark = 0
        let marked = 0
        for (let at = 0; at < data.length; at += 4) {
          const [red, green, blue] = data.subarray(at, at + 3) as unknown as [
            number,
            number,
            number,
          ]
          if (Math.max(red, green, blue) < 90) dark++
          if (red > 200 && green > 180 && blue < 150) marked++
        }
        return { dark, marked }
      },
      { rect, paper: A5 },
    )

for (const platform of ['MacIntel', 'Win32']) {
  test(`an A5 file is printed on A5 paper, and its booklet on the chosen paper, on ${platform}`, async ({
    page,
  }) => {
    await pretendToBeOn(page, platform)
    await openA5(page)
    await startPrinting(page)
    await layOut(page)
    const { sizes, pictures } = await printed(page)
    expect(sizes).toEqual(Array(5).fill(A5))
    expect(pictures).toEqual(Array(5).fill(1))

    await startPrinting(page)
    await choose(page, 'Page sizing & handling', 'Booklet')
    await expect(printing(page).getByRole('checkbox', { name: 'Two-sided by hand' })).toBeVisible()
    await choose(page, 'Paper', 'US Letter')
    await layOut(page)
    const booklet = await printed(page)
    expect(booklet.sizes).toEqual(Array(4).fill(LETTER))
    expect(booklet.pictures).toEqual(Array(4).fill(1))
  })
}

test('the chosen pages are printed with what was typed and marked', async ({ page }) => {
  const field = await openA5(page)
  const wholePage: Rect = [0, 0, A5.width, A5.height]
  await startPrinting(page)
  await layOut(page)
  const unmarked = await countDarkAndMarkedDots(page, 1, wholePage)
  const empty = await countDarkAndMarkedDots(page, 4, field)
  await printed(page)

  await highlight(page, page, 'How we run')
  await fillForm(page, page, 'Ada Lovelace')
  await goTo(page, 1)
  await startPrinting(page)
  await printing(page).getByRole('textbox', { name: 'Pages' }).fill('1, 4')
  await layOut(page)
  expect((await countDarkAndMarkedDots(page, 1, wholePage)).marked).toBeGreaterThan(
    unmarked.marked + 500,
  )
  expect((await countDarkAndMarkedDots(page, 2, field)).dark).toBeGreaterThan(empty.dark + 100)
  expect((await printed(page)).sizes).toEqual([A5, A5])
})

test('two pages share a sheet, and only those of the chosen range', async ({ page }) => {
  await openA5(page)
  await startPrinting(page)
  await printing(page).getByRole('textbox', { name: 'Pages' }).fill('2-4')
  await choose(page, 'Page sizing & handling', 'Multiple')
  await layOut(page)
  expect((await printed(page)).pictures).toEqual([1, 1])
})

test('the dialog offers only what a page can do', async ({ page }) => {
  await pretendToBeOn(page, 'Win32')
  await openA5(page)
  await startPrinting(page)
  await expect(printing(page).getByRole('button', { name: 'Paper', exact: true })).toBeFocused()
  for (const name of ['Printer', 'Double-sided'])
    await expect(printing(page).getByRole('button', { name, exact: true })).toHaveCount(0)
  await expect(printing(page).getByRole('spinbutton', { name: 'Copies' })).toHaveCount(0)
  await expect(printing(page).getByRole('checkbox', { name: 'Collate' })).toHaveCount(0)
  await expect(printing(page).getByRole('checkbox', { name: 'Print in grayscale' })).toBeVisible()

  await printing(page).getByRole('button', { name: 'Page Setup…' }).click()
  const setup = page.getByRole('dialog', { name: 'Page Setup' })
  await expect(setup.getByRole('button', { name: 'Paper size' })).toBeVisible()
  await expect(setup.getByRole('button', { name: 'Format for' })).toHaveCount(0)
})
