import { expect, test, type Page } from '@playwright/test'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { fontFile } from '../font-file'
import { open, sample } from './editor'

const KOREAN = '시험용 글꼴'

interface LocalFont {
  family: string
  postscriptName: string
  style: string
}
type Browser = Window & {
  queryLocalFonts(): Promise<LocalFont[]>
  timesAsked: number
}

/** GenOffice does not find every font of a Mac. It finds these, and one of them is on every computer. */
const USUAL = ['Georgia', 'Verdana', 'DejaVu Sans', 'Liberation Serif']

const OTHER_FONTS = 5

async function giveUsualFontKoreanName(page: Page) {
  const file = Buffer.from(fontFile([['Any', KOREAN]])).toString('base64')
  await page.addInitScript(
    ([base64, usual, others]) => {
      const browser = window as unknown as Browser
      const query = browser.queryLocalFonts.bind(window)
      browser.timesAsked = 0
      browser.queryLocalFonts = async () => {
        browser.timesAsked++
        const fonts = await query()
        const first =
          fonts.find(
            (font) => usual.includes(font.family) && /^(regular|book|roman)$/i.test(font.style),
          ) ?? fonts.find((font) => usual.includes(font.family))
        if (!first) return fonts
        const { family, postscriptName, style } = first
        const bytes = Uint8Array.from(atob(base64), (letter) => letter.charCodeAt(0))
        const blob = async () => new Blob([bytes])
        return [
          { family, postscriptName, style, blob },
          ...fonts.filter((font) => font.family !== family).slice(0, others),
        ]
      }
    },
    [file, USUAL, OTHER_FONTS] as const,
  )
}
const timesAsked = (page: Page) => page.evaluate(() => (window as unknown as Browser).timesAsked)
const firstFamily = (page: Page) =>
  page.evaluate(async () => (await (window as unknown as Browser).queryLocalFonts())[0]!.family)

function withKoreanFont(name: string, font: string) {
  const parts = unzipSync(sample(name))
  for (const part of Object.keys(parts).filter((each) => each.endsWith('.xml')))
    parts[part] = strToU8(strFromU8(parts[part]!).replaceAll(`"${font}"`, `"${KOREAN}"`))
  return Buffer.from(zipSync(parts))
}

const editors = [
  {
    editor: 'docs',
    file: 'report.docx',
    font: '맑은 고딕',
    opened: (page: Page) => page.getByText('서부센터는 4월에 지게차'),
    familiesDrawn: (page: Page) =>
      page
        .locator('.ProseMirror p')
        .first()
        .evaluate((line) => getComputedStyle(line).fontFamily),
  },
  {
    editor: 'sheets',
    file: 'sales.xlsx',
    font: 'Calibri',
    opened: (page: Page) => page.getByText('통합 문서를 모두 로드했습니다').first(),
    familiesDrawn: (page: Page, family: string) =>
      page.evaluate(
        ([korean, english]) => {
          const canvas = document.createElement('canvas').getContext('2d')!
          const widthIn = (name: string) => {
            canvas.font = `100px "${name}", monospace`
            return canvas.measureText('Wave 12').width
          }
          return widthIn(korean!) === widthIn(english!) ? english! : ''
        },
        [KOREAN, family],
      ),
  },
  {
    editor: 'slides',
    file: 'korean.pptx',
    font: '없는 글꼴',
    opened: (page: Page) => page.locator('.thumb').first(),
    familiesDrawn: (page: Page) =>
      page.evaluate(async () => {
        const { slidesApi } = window as unknown as {
          slidesApi: {
            getRenderSlides(): Promise<
              { nodes: { text: { lines: { runs: { fontFamily: string }[] }[] } }[] }[]
            >
          }
        }
        const slides = await slidesApi.getRenderSlides()
        const runs = slides[4]!.nodes[1]!.text.lines.flatMap((line) => line.runs)
        return runs.map((run) => run.fontFamily).join()
      }),
  },
]

for (const { editor, file, font, opened, familiesDrawn } of editors)
  test(`${editor}: a font is found by its Korean name once the page may read fonts, and nothing asks before`, async ({
    page,
    context,
  }) => {
    test.slow()
    await giveUsualFontKoreanName(page)
    const problems = await open(page, editor, file, withKoreanFont(file, font))
    await expect(opened(page)).toBeVisible({ timeout: 30_000 })
    expect(await timesAsked(page)).toBe(0)

    await context.grantPermissions(['local-fonts'])
    const family = await firstFamily(page)
    await expect.poll(() => familiesDrawn(page, family), { timeout: 60_000 }).toContain(family)
    expect(problems).toEqual([])
  })
