import { expect, test, type Page } from '@playwright/test'
import { familyVerticalMetrics } from '../../../packages/font-metrics/src/index'
import { askForMetrics, openReport } from './docs-fonts'

test.describe.configure({ mode: 'serial' })

test('Word: a font that only the editor brings, or a name of one face, is not an installed font', async ({
  page,
}) => {
  await openReport(page)
  await page.evaluate(() => document.fonts.load('16px "Latin Sans GO"'))
  for (const name of [
    'No Such Font',
    'Latin Sans GO',
    'ArialMT',
    'TimesNewRomanPS-BoldMT',
    'PingFangSC-Regular',
  ])
    expect(await askForMetrics(page, name), name).toBeNull()
})

test('Word: spaces and hyphens in the name of a font make no difference', async ({ page }) => {
  await openReport(page)
  const inTableOfGenOffice = ['Apple SD Gothic Neo', 'Arial Unicode MS', 'Times New Roman']
  const installed = inTableOfGenOffice.filter((family) => familyVerticalMetrics(family))
  test.skip(installed.length === 0, 'the computer has none of these fonts')
  for (const family of installed)
    for (const separator of ['', '-'])
      expect(await askForMetrics(page, family.replaceAll(' ', separator)), family).toEqual(
        await askForMetrics(page, family),
      )
})

/** Unlike `page.evaluate`, does not count as a click, which would let the page ask for fonts. */
async function watchQuestions(page: Page) {
  const seen = { asked: 0, answered: 0 }
  page.on('console', (message) => {
    if (message.text() === 'fonts asked') seen.asked++
    if (message.text() === 'fonts answered') seen.answered++
  })
  await page.addInitScript(() => {
    const browser = window as unknown as { queryLocalFonts(): Promise<unknown> }
    const query = browser.queryLocalFonts
    browser.queryLocalFonts = () => {
      console.log('fonts asked')
      return query.call(window).finally(() => console.log('fonts answered'))
    }
  })
  const answers = (count: number) => expect.poll(() => seen.answered, { timeout: 0 }).toBe(count)
  return { seen, answers }
}

test('Word: opening documents asks for no fonts; the font list does, has its own when refused and the installed ones when allowed', async ({
  page,
  context,
}) => {
  // macOS lists its fonts in 0.2 s for one browser and took 16 s for five at once.
  test.slow()
  const { seen, answers } = await watchQuestions(page)
  const problems = await openReport(page)
  const caret = page.locator('.rb-font-family + .rb-combo-caret')
  const own = page.locator('.rb-font-family-menu [data-font-key^="b:"]')
  const installed = page.locator('.rb-font-family-menu [data-font-key^="s:"]')

  await page.locator('.ProseMirror p').first().click()
  await page
    .workers()
    .find((worker) => worker.url().includes('/docs.worker'))!
    .evaluate(() => postMessage({ type: 'event', channel: 'menu:command', args: ['new'] }))
  await expect(page.locator('.ProseMirror.doc-page')).toHaveText('')
  expect(seen.asked).toBe(0)

  await caret.click()
  await answers(1)
  await expect(own).not.toHaveCount(0)
  await expect(installed).toHaveCount(0)
  await caret.click()

  await context.grantPermissions(['local-fonts'])
  await caret.click()
  await answers(2)
  await expect(installed).not.toHaveCount(0)
  expect(seen.asked).toBe(2)
  const listed = [...(await own.allInnerTexts()), ...(await installed.allInnerTexts())]
  const families = await page.evaluate(async () => {
    const browser = window as unknown as { queryLocalFonts(): Promise<{ family: string }[]> }
    return (await browser.queryLocalFonts()).map((font) => font.family)
  })
  expect(listed).toEqual(expect.arrayContaining(families))
  expect(problems).toEqual([])
})
