import { expect, test, type Page } from '@playwright/test'
import {
  familyVerticalMetrics,
  type FaceVerticalMetrics,
} from '../../../packages/font-metrics/src/index'
import { open } from './editor'

const FAMILIES = [
  'Apple SD Gothic Neo',
  'AppleMyungjo',
  'Arial',
  'Arial Unicode MS',
  'DejaVu Sans',
  'Georgia',
  'GungSeo',
  'Helvetica',
  'Liberation Serif',
  'Malgun Gothic',
  'Noto Sans CJK KR',
  'Times New Roman',
]

async function openReport(page: Page) {
  const problems = await open(page, 'docs', 'report.docx')
  page.on('console', (message) => {
    if (message.type() === 'error') problems.push(message.text())
  })
  await expect(page.getByText('서부센터는 4월에 지게차')).toBeVisible({ timeout: 30_000 })
  return problems
}

const askForMetrics = (page: Page, family: string) =>
  page.evaluate(
    (name) =>
      (
        window as unknown as {
          desktop: { fontMetrics(family: string): Promise<FaceVerticalMetrics | null> }
        }
      ).desktop.fontMetrics(name),
    family.toLowerCase(),
  )

const EAST_ASIAN_CODE_PAGES = 0x3e0000
const lineOf = (face: FaceVerticalMetrics) => ({
  ascent: face.hheaAscender / face.unitsPerEm,
  descent: -face.hheaDescender / face.unitsPerEm,
  gap: face.hheaLineGap / face.unitsPerEm,
})
const isEastAsian = (face: FaceVerticalMetrics) =>
  ((face.codePageRange1 ?? 0) & EAST_ASIAN_CODE_PAGES) !== 0

test('Word: on a dense screen and with no permission, an installed font measures as its file says', async ({
  playwright,
  channel,
  baseURL,
}) => {
  const args = ['--force-device-scale-factor=4']
  const browser = await playwright.chromium.launch({ channel, args })
  try {
    const page = await browser.newPage({ baseURL })
    await openReport(page)

    const installed = FAMILIES.filter((family) => familyVerticalMetrics(family))
    expect(installed).not.toEqual([])
    for (const family of installed) {
      const [measured, inFile] = [await askForMetrics(page, family), familyVerticalMetrics(family)!]
      expect(measured, family).not.toBeNull()
      const [line, expected] = [lineOf(measured!), lineOf(inFile)]
      for (const part of ['ascent', 'descent', 'gap'] as const)
        expect(line[part], `${family} ${part}`).toBeCloseTo(expected[part], 2.5)
      expect(isEastAsian(measured!), `${family} is East Asian`).toBe(isEastAsian(inFile))
    }
  } finally {
    await browser.close()
  }
})

test('Word: a font that only the editor brings, or a name of one face, is not an installed font', async ({
  page,
}) => {
  await openReport(page)
  await page.evaluate(() => document.fonts.load('16px "Latin Sans GO"'))
  for (const name of ['No Such Font', 'Latin Sans GO', 'ArialMT', 'TimesNewRomanPS-BoldMT'])
    expect(await askForMetrics(page, name), name).toBeNull()
})

/** Unlike `page.evaluate`, does not count as a click, which would let the page ask for fonts. */
async function countQuestions(page: Page) {
  let questions = 0
  page.on('console', (message) => {
    if (message.text() === 'asked for fonts') questions++
  })
  await page.addInitScript(() => {
    const page = window as unknown as { queryLocalFonts(): Promise<unknown> }
    const query = page.queryLocalFonts
    page.queryLocalFonts = () => {
      console.log('asked for fonts')
      return query.call(window)
    }
  })
  return () => questions
}

test('Word: only the font list asks for fonts, has its own when refused and the installed ones when allowed', async ({
  page,
  context,
}) => {
  const questions = await countQuestions(page)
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
  expect(questions()).toBe(0)

  await caret.click()
  await expect.poll(questions).toBe(1)
  await expect(own).not.toHaveCount(0)
  await expect(installed).toHaveCount(0)
  await caret.click()

  await context.grantPermissions(['local-fonts'])
  await caret.click()
  await expect(installed).not.toHaveCount(0)
  expect(questions()).toBe(2)
  const listed = [...(await own.allInnerTexts()), ...(await installed.allInnerTexts())]
  const families = await page.evaluate(async () => {
    const page = window as unknown as { queryLocalFonts(): Promise<{ family: string }[]> }
    return (await page.queryLocalFonts()).map((font) => font.family)
  })
  expect(listed).toEqual(expect.arrayContaining(families))
  expect(problems).toEqual([])
})
