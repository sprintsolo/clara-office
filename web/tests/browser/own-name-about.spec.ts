import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, test, type Page } from '@playwright/test'
import { strFromU8, unzipSync } from 'fflate'
import { confirmHiding, HIDE_FROM_AI, open, openNew, save } from './editor'
import { choose } from './menu'

const web = resolve(fileURLToPath(new URL('../..', import.meta.url)))
const repo = resolve(web, '..')
const dist = join(web, 'dist')
const version = (JSON.parse(readFileSync(join(web, 'package.json'), 'utf8')) as { version: string })
  .version

function builtFiles(folder: string): string[] {
  const out: string[] = []
  for (const entry of readdirSync(folder, { withFileTypes: true })) {
    const full = join(folder, entry.name)
    if (entry.isDirectory()) out.push(...builtFiles(full))
    else if (/\.(js|html|css)$/.test(entry.name)) out.push(full)
  }
  return out
}

async function expectOwnIcon(page: Page) {
  const href = await page.locator('link[rel="icon"]').getAttribute('href')
  expect(href).toBeTruthy()
  expect(href).not.toBe('data:,')
  const response = await page.request.get(new URL(href!, page.url()).href)
  expect(response.ok()).toBe(true)
  const svg = await response.text()
  expect(svg).toContain('<svg')
  expect(svg).toContain('#7033FF')
  await expect(page.locator('.genspark-mark, .genspark-badge')).toHaveCount(0)
}

async function openAndVerifyAbout(
  page: Page,
  helpLabel: string,
  aboutLabel: string,
  menuLabel = '메뉴',
) {
  await page.getByRole('button', { name: menuLabel, exact: true }).click()
  await page.getByRole('menuitem', { name: helpLabel, exact: true }).click()
  await page.getByRole('menuitem', { name: aboutLabel, exact: true }).click()

  const dialog = page.locator('dialog.co-about')
  await expect(dialog).toBeVisible()
  await expect(dialog).toContainText('Clara Office')
  await expect(dialog).toContainText(version)
  const link = dialog.locator('a[href="https://github.com/genspark-ai/genoffice"]')
  await expect(link).toBeVisible()
  await expect(link).toHaveText('GenOffice')

  for (const file of ['NOTICE', 'LICENSE', 'THIRD-PARTY-NOTICES.txt']) {
    const anchor = dialog.locator(`a[href$="/${file}"]`)
    await expect(anchor).toBeVisible()
    const href = await anchor.getAttribute('href')
    const res = await page.request.get(href!)
    expect(res.ok(), file).toBe(true)
  }

  const light = dialog.locator('img.co-about-mark-light')
  const dark = dialog.locator('img.co-about-mark-dark')
  await expect(light).toBeVisible()
  await expect(dark).toBeHidden()
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'))
  await expect(dark).toBeVisible()
  await expect(light).toBeHidden()
  await page.evaluate(() => document.documentElement.removeAttribute('data-theme'))

  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
}

test('Word: own icon, About window in multiple languages, new document Application, and .doc conversion dialog', async ({
  page,
}) => {
  const problems = await openNew(page, 'docs')
  await expect(page.locator('.ProseMirror.doc-page')).toBeVisible({ timeout: 30_000 })
  await expectOwnIcon(page)
  await openAndVerifyAbout(page, '도움말', 'Clara Office 정보')

  await page.locator('.ProseMirror.doc-page').click()
  await page.keyboard.type('Hello')
  const bytes = await save(page)
  const appXml = strFromU8(unzipSync(bytes)['docProps/app.xml']!)
  expect(appXml).toContain('<Application>Clara Office</Application>')
  expect(appXml).not.toContain('GenOffice')

  const docFixture = resolve(repo, 'packages/doc2docx/tests/fixtures/text-basic.doc')
  const chooser = page.waitForEvent('filechooser')
  await choose(page, '파일', '열기…')
  await (await chooser).setFiles(docFixture)
  const prompt = page.locator('dialog.co-dialog')
  await expect(prompt).toBeVisible()
  await expect(prompt).toContainText('Clara Office')
  await expect(prompt).not.toContainText('GenOffice')
  await page.keyboard.press('Escape')
  await expect(prompt).toHaveCount(0)

  await page.goto('/docs.html?lang=en')
  await expect(page.locator('.ProseMirror.doc-page')).toBeVisible({ timeout: 30_000 })
  await openAndVerifyAbout(page, 'Help', 'About Clara Office', 'Menu')
  const enChooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Menu', exact: true }).click()
  await page.getByRole('menuitem', { name: 'File', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Open…', exact: true }).click()
  await (await enChooser).setFiles(docFixture)
  await expect(prompt).toBeVisible()
  await expect(prompt).toContainText('Clara Office edits .docx, not Word 97-2003 documents.')
  await expect(prompt).not.toContainText('GenOffice')
  await page.keyboard.press('Escape')

  expect(problems).toEqual([])
})

test('Excel: own title, icon, About window, and hidden cells keep GenOffice redaction identifiers', async ({
  page,
}) => {
  const problems = await open(page, 'sheets', 'sales.xlsx')
  await expect(page.getByText('통합 문서를 모두 로드했습니다').first()).toBeVisible({
    timeout: 30_000,
  })
  await expect(page).toHaveTitle('Clara Office Sheets')
  await expectOwnIcon(page)
  await openAndVerifyAbout(page, '도움말', 'Clara Office 정보')

  const grid = page.locator('canvas[id^=univer-sheet-main-canvas]')
  await grid.click({ position: { x: 110, y: 97 }, button: 'right' })
  await page.getByText(HIDE_FROM_AI, { exact: true }).click()
  await confirmHiding(page, '비밀 셀')
  const saved = unzipSync(await save(page))
  expect(strFromU8(saved['xl/gxRedactions.json']!)).toContain('비밀 셀')
  expect(strFromU8(saved['xl/_rels/workbook.xml.rels']!)).toContain(
    'https://schemas.genspark.ai/genoffice/2026/relationships/redactions',
  )
  expect(problems).toEqual([])
})

test('PowerPoint: own title, icon, About window, Paste Special label, and font downloads are off', async ({
  context,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  const page = await context.newPage()
  const problems = await open(page, 'slides', 'plan.pptx')
  await expect(page.locator('.thumb')).toHaveCount(3, { timeout: 30_000 })
  await expect(page).toHaveTitle('Clara Office Slides')
  await expectOwnIcon(page)
  await openAndVerifyAbout(page, '도움말', 'Clara Office 정보')

  const stage = page.locator('canvas').last()
  await stage.click({ position: { x: 486, y: 300 } })
  await page.keyboard.press('ControlOrMeta+c')
  await page.waitForTimeout(400)
  await choose(page, '편집', '선택하여 붙여넣기…')
  const modal = page.locator('.modal, [role="dialog"]').first()
  await expect(modal).toBeVisible()
  await expect(modal).toContainText('Clara Office Slides 개체')
  await expect(modal).not.toContainText('GenOffice')
  await page.keyboard.press('Escape')

  const fontApi = await page.evaluate(async () => {
    const api = (
      window as unknown as {
        slidesApi: {
          fontCatalog(): Promise<unknown[]>
          fontMissing(): Promise<unknown[]>
          fontDownload(family: string): Promise<{ ok: boolean; error?: string }>
          aiGskLogin(): Promise<void>
        }
      }
    ).slidesApi
    let loginError = ''
    try {
      await api.aiGskLogin()
    } catch (error) {
      loginError = String(error)
    }
    return {
      catalog: await api.fontCatalog(),
      missing: await api.fontMissing(),
      download: await api.fontDownload('Roboto'),
      loginError,
    }
  })
  expect(fontApi.catalog).toEqual([])
  expect(fontApi.missing).toEqual([])
  expect(fontApi.download.ok).toBe(false)
  expect(fontApi.loginError).toMatch(/No handler|off/)
  expect(problems).toEqual([])
})

test('Word: gallery cover page preserves GenOffice cover bookmarks', async ({ page }) => {
  const problems = await openNew(page, 'docs')
  await expect(page.locator('.ProseMirror.doc-page')).toBeVisible({ timeout: 30_000 })
  await page.getByRole('button', { name: '삽입', exact: true }).click()
  await page.getByRole('button', { name: '표지' }).click()
  await page.locator('.cover-gallery button, .layout-menu button').first().click()
  await expect(page.locator('.ProseMirror.doc-page')).toContainText(/\S/)
  const xml = strFromU8(unzipSync(await save(page))['word/document.xml']!)
  expect(xml).toContain('_GenOfficeCoverPage')
  expect(xml).toContain('_GenOfficeCoverPageEnd')
  expect(problems).toEqual([])
})

test('built files contain no sign-in, usage statistics, update check, or font download', () => {
  const forbidden = [
    'office_addin_auth',
    'api_tokens/create',
    'ensureGenofficeLogin',
    'GensparkLoginButton',
    'GensparkMark',
    'google-analytics.com',
    'genofficeAnalytics',
    'install_first_launch',
    'analyticsClientId',
    'electron-updater',
    'quitAndInstall',
    'update-downloaded',
    'docs-updater',
    'app-update.yml',
    'Restart & Install',
    'genofficeFontCdn',
    'GENOFFICE_FONT_CDN_URL',
    'downloadCatalogEntry',
    'font downloads are unavailable',
  ]
  const files = builtFiles(dist)
  expect(files.length).toBeGreaterThan(0)
  const found: string[] = []
  for (const file of files) {
    const text = readFileSync(file, 'utf8')
    for (const marker of forbidden) {
      if (text.includes(marker)) found.push(`${relative(dist, file)}: ${marker}`)
    }
  }
  expect(found).toEqual([])
})
