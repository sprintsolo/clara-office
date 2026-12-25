import { readdirSync, readFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { open, sample } from './editor'

const DOCUMENT = 'word/document.xml'
const CHINESE_FONT = /Noto(Sans|Serif)CJKsc-Regular-subset/
const WITHOUT_CHINESE = /Noto(Sans|Serif)CJKsc-without-Han/
const INTERFACE_TEXT = /interface-text_([\w-]+)-[\w-]{8}\.js$/

const DOCS = new URL('../../../apps/docs/src/', import.meta.url)
const source = (path: string) => readFileSync(new URL(path, DOCS), 'utf8')
const LANGUAGES = readdirSync(new URL('renderer/i18n/app', DOCS)).map((file) => file.slice(0, -3))

const textOf = (code: string, key: string) =>
  new RegExp(`\\b${key}:\\s*(['"])(.*)\\1`).exec(code)![2]!
const MAIN = source('main/docs-main.ts')
const textOfMain = (lang: string, key: string) =>
  textOf(MAIN.slice(MAIN.search(new RegExp(`^  '?${lang}'?: \\{$`, 'm'))), key)

function downloads(page: Page) {
  const files: string[] = []
  page.on('request', (request) => files.push(new URL(request.url()).pathname))
  return {
    chineseFonts: () => files.filter((file) => CHINESE_FONT.test(file)),
    fontsWithoutChinese: () => files.filter((file) => WITHOUT_CHINESE.test(file)),
    languages: () => new Set(files.flatMap((file) => INTERFACE_TEXT.exec(file)?.[1] ?? [])),
  }
}

const IN_ARIAL =
  '<w:rPr><w:rFonts w:hint="eastAsia" w:ascii="Arial" w:hAnsi="Arial" w:eastAsia="Arial"/></w:rPr>'

function reportWith(text: string, runProperties = '') {
  const parts = unzipSync(sample('report.docx'))
  const run = `<w:r>${runProperties}<w:t xml:space="preserve">${text}</w:t></w:r>`
  parts[DOCUMENT] = strToU8(strFromU8(parts[DOCUMENT]!).replace('</w:p>', `${run}</w:p>`))
  return Buffer.from(zipSync(parts))
}
async function openReport(page: Page, bytes: ReturnType<typeof reportWith>) {
  const problems = await open(page, 'docs', 'report.docx', bytes)
  await expect(page.locator('.ProseMirror p').first()).toBeVisible({ timeout: 30_000 })
  await expect(page.locator('.status-page')).toHaveText(/\d/)
  await page.waitForLoadState('networkidle')
  return problems
}

const chooseInMenu = (page: Page, command: string) =>
  page
    .workers()
    .find((worker) => worker.url().includes('docs.worker'))!
    .evaluate((id) => postMessage({ type: 'event', channel: 'menu:command', args: [id] }), command)

test('Word: Korean text downloads its own language and no Chinese font', async ({ page }) => {
  const { chineseFonts, fontsWithoutChinese, languages } = downloads(page)
  const text = '“갑”은 ㈜서부, 면적은 33㎡, ㉠ ① ※ ★ 「표」 뷁'
  const problems = await openReport(page, reportWith(text, IN_ARIAL))
  await expect(page.locator('.doc-ea-quotes').first()).toHaveText('“')
  await expect.poll(fontsWithoutChinese).not.toHaveLength(0)
  expect(chineseFonts()).toEqual([])
  expect([...languages()]).toEqual(['ko'])
  expect(problems).toEqual([])
})

test('Word: the stand-in for a missing Korean font is named without downloading it', async ({
  page,
}) => {
  const { chineseFonts } = downloads(page)
  await openReport(page, sample('report.docx'))
  await chooseInMenu(page, 'format-font-substitution')
  const standIn = page.locator('.font-substitution-dialog tr[data-font="맑은 고딕"] option').first()
  await expect(standIn).toContainText('Noto Sans CJK GO')
  expect(chineseFonts()).toEqual([])
})

test('Word: Chinese characters in Korean text download the font that draws them', async ({
  page,
}) => {
  const { chineseFonts } = downloads(page)
  await openReport(page, reportWith('甲과 乙'))
  await expect.poll(chineseFonts).toHaveLength(1)
})

for (const [what, text] of [
  ['kana', 'カナ'],
  ['a Chinese number in parentheses', '㈠'],
] as const)
  test(`Word: ${what} in Korean text download the small font that draws them`, async ({ page }) => {
    const { chineseFonts, fontsWithoutChinese } = downloads(page)
    await openReport(page, reportWith(text))
    await expect.poll(fontsWithoutChinese).toHaveLength(1)
    expect(chineseFonts()).toEqual([])
  })

test('Word: the editor opens in English when the file of the language does not arrive', async ({
  page,
}) => {
  await page.route(INTERFACE_TEXT, (route) => route.abort())
  await openReport(page, sample('report.docx'))
  await expect(page.locator('.ribbon-tab[data-tab=home]')).toHaveText('Home')
  await page.locator('.ProseMirror p').first().click()
  await page.keyboard.type('a')
  await chooseInMenu(page, 'new')
  await expect(page.locator('.co-dialog')).toContainText(textOfMain('en', 'closeUnsavedMsg'))
})

for (const lang of LANGUAGES)
  test(`Word: the ribbon, a dialog and a message are in the language ${lang}`, async ({ page }) => {
    const { languages } = downloads(page)
    const ribbon = source(`renderer/i18n/ribbon/${lang}.ts`)
    const app = source(`renderer/i18n/app/${lang}.ts`)
    await page.goto(`/docs.html?lang=${lang}`)
    const document = page.locator('.ProseMirror.doc-page')
    await document.click({ timeout: 30_000 })
    await page.keyboard.type('a')

    for (const [tab, label] of [
      ['home', textOf(ribbon, 'ribbonTabHome')],
      ['layout', textOf(ribbon, 'ribbonTabLayout')],
      ['view', textOf(ribbon, 'ribbonTabView')],
    ] as const)
      await expect(page.locator(`.ribbon-tab[data-tab=${tab}]`)).toHaveText(label)

    await chooseInMenu(page, 'word-count')
    const dialog = page.getByRole('dialog', { name: textOf(app, 'appWordCountTitle'), exact: true })
    await expect(dialog).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)

    await chooseInMenu(page, 'new')
    await expect(page.locator('.co-dialog')).toContainText(textOfMain(lang, 'closeUnsavedMsg'))
    expect([...languages()]).toEqual(lang === 'en' || lang === 'zh' ? [] : [lang])
  })
