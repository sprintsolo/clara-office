import { expect, test, type Page } from '@playwright/test'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { filesFrom, open, pretendToBeOn, press, sample, sendSlidesCommand } from './editor'
import { choose } from './menu'

const saveButton = (page: Page) => page.getByRole('button', { name: /^저장 ?\(/ })
const SHEET = 'xl/worksheets/sheet1.xml'
const BOOK = 'xl/workbook.xml'
const SLIDE = 'ppt/slides/slide1.xml'
const partOf = (file: Buffer, name: string) => strFromU8(unzipSync(file)[name]!)

async function openWorkbook(page: Page, bytes = sample('sales.xlsx')) {
  const problems = await open(page, 'sheets', 'sales.xlsx', bytes)
  await expect(page.getByText('통합 문서를 모두 로드했습니다').first()).toBeVisible({
    timeout: 30_000,
  })
  return problems
}
const selectCell = (page: Page) =>
  page.locator('canvas[id^=univer-sheet-main-canvas]').click({ position: { x: 110, y: 97 } })
async function typeIntoCell(page: Page, text: string) {
  await selectCell(page)
  await page.keyboard.type(text)
  await page.keyboard.press('Enter')
  await expect(saveButton(page)).toBeEnabled()
}

async function openDeck(page: Page) {
  const problems = await open(page, 'slides', 'plan.pptx')
  await expect(page.locator('.thumb')).toHaveCount(3, { timeout: 30_000 })
  return problems
}
async function editTitle(page: Page) {
  const slide = page.locator('canvas').last()
  await slide.dblclick({ position: { x: 486, y: 300 } })
  await expect(page.locator('.slide-text-editor')).toBeVisible()
}
async function typeIntoTitle(page: Page, text: string) {
  await editTitle(page)
  await page.keyboard.type(text)
}

const commandKey = (page: Page) =>
  page.evaluate(() => (/mac/i.test(navigator.platform) ? 'Meta' : 'Control'))

const EDITORS = {
  Excel: {
    openSample: openWorkbook,
    begin: selectCell,
    type: typeIntoCell,
    part: SHEET,
    file: 'sales.xlsx',
  },
  PowerPoint: {
    openSample: openDeck,
    begin: editTitle,
    type: typeIntoTitle,
    part: SLIDE,
    file: 'plan.pptx',
  },
}

for (const [editor, { openSample, begin, type, part, file }] of Object.entries(EDITORS)) {
  for (const [platform, command] of [
    ['MacIntel', 'Meta'],
    ['Win32', 'Control'],
  ] as const)
    for (const [layout, s] of [
      ['a Latin', 's'],
      ['a Korean', 'ㄴ'],
    ] as const)
      test(`${editor}: ${command}+S on ${platform} saves one file from ${layout} keyboard`, async ({
        page,
      }) => {
        await pretendToBeOn(page, platform)
        const problems = await openSample(page)
        const files = filesFrom(page)
        await type(page, 'typed')
        await press(page, [command], s, 'KeyS')
        await expect.poll(() => files.length).toBe(1)
        await expect(saveButton(page)).toBeDisabled()
        expect(files.map(({ name }) => name)).toEqual([file])
        expect(partOf(await files[0]!.bytes, part)).toContain('typed')
        expect(problems).toEqual([])
      })

  test(`${editor}: a syllable that is still being composed is saved`, async ({ page }) => {
    await openSample(page)
    const files = filesFrom(page)
    await begin(page)
    const ime = await page.context().newCDPSession(page)
    for (const text of ['ㅎ', '하', '한'])
      await ime.send('Input.imeSetComposition', { text, selectionStart: 1, selectionEnd: 1 })
    await press(page, [await commandKey(page)], 'ㄴ', 'KeyS')
    await expect.poll(() => files.length).toBe(1)
    expect(partOf(await files[0]!.bytes, part)).toMatch(/한/)
  })

  test(`${editor}: a save key that is held down saves once`, async ({ page }) => {
    await openSample(page)
    const files = filesFrom(page)
    await type(page, 'typed')
    await page.keyboard.down('ControlOrMeta')
    for (let repeat = 0; repeat < 5; repeat++) await page.keyboard.down('s')
    await page.keyboard.up('s')
    await page.keyboard.up('ControlOrMeta')
    await expect.poll(() => files.length).toBe(1)
    await expect(saveButton(page)).toBeDisabled()
    await page.keyboard.press('ControlOrMeta+Shift+s')
    await expect(page.getByRole('heading', { name: '다른 이름으로 저장' })).toBeVisible()
    expect(files).toHaveLength(1)
  })

  test(`${editor}: Open asks about unsaved edits after the file was picked`, async ({ page }) => {
    const problems = await openSample(page)
    const files = filesFrom(page)
    await type(page, 'typed')
    const pickAnother = async () => {
      const chooser = page.waitForEvent('filechooser')
      await choose(page, '파일', editor === 'Excel' ? '통합 문서 열기…' : '열기…')
      await (
        await chooser
      ).setFiles({ name: `next-${file}`, mimeType: '', buffer: another[editor as 'Excel'] })
    }
    const isOpen = page.getByText(OTHER_CONTENT[editor as 'Excel']).first()

    await pickAnother()
    await question(page).getByRole('button', { name: '취소' }).click()
    await expect(saveButton(page)).toBeEnabled()
    await expect(isOpen).toHaveCount(0)
    expect(files).toEqual([])

    await pickAnother()
    await question(page).getByRole('button', { name: '저장', exact: true }).click()
    await expect(isOpen).toBeVisible({ timeout: 30_000 })
    await expect(saveButton(page)).toBeDisabled()
    expect(files.map(({ name }) => name)).toEqual([file])
    expect(partOf(await files[0]!.bytes, part)).toContain('typed')
    expect(problems).toEqual([])
  })
}

const rename = (bytes: Buffer, part: string, from: string, to: string) => {
  const parts = unzipSync(bytes)
  const xml = strFromU8(parts[part]!)
  expect(xml).toContain(from)
  return Buffer.from(zipSync({ ...parts, [part]: strToU8(xml.replace(from, to)) }))
}
const OTHER_CONTENT = { Excel: '다음장', PowerPoint: 'next-plan.pptx' }
const another = {
  Excel: rename(sample('sales.xlsx'), BOOK, 'name="요약"', 'name="다음장"'),
  PowerPoint: sample('plan.pptx'),
}

const question = (page: Page) => page.getByRole('dialog').filter({ hasText: '저장하지 않은 변경' })

test('PowerPoint: a recent file asks about unsaved edits, and discards them when told to', async ({
  page,
}) => {
  await openDeck(page)
  const files = filesFrom(page)
  await sendSlidesCommand(page, 'new-slide')
  await expect(page.locator('.thumb')).toHaveCount(4)
  await choose(page, '파일', '최근 문서 열기', 'plan.pptx')
  await question(page).getByRole('button', { name: '취소' }).click()
  await expect(page.locator('.thumb')).toHaveCount(4)
  await choose(page, '파일', '최근 문서 열기', 'plan.pptx')
  await question(page).getByRole('button', { name: '저장 안 함' }).click()
  await expect(page.locator('.thumb')).toHaveCount(3)
  await expect(saveButton(page)).toBeDisabled()
  expect(files).toEqual([])
})

test('PowerPoint: a new presentation opens in a tab of its own', async ({ page }) => {
  await openDeck(page)
  await sendSlidesCommand(page, 'new-slide')
  await expect(page.locator('.thumb')).toHaveCount(4)
  const opened = page.waitForEvent('popup')
  await choose(page, '파일', '새 프레젠테이션')
  const tab = await opened
  await expect(tab.locator('.thumb')).toHaveCount(1, { timeout: 30_000 })
  await expect(tab.getByRole('button', { name: '삽입', exact: true })).toBeVisible()
  await expect(page.locator('.thumb')).toHaveCount(4)
})

test('PowerPoint: the page asks before it closes while text is being typed', async ({ page }) => {
  await openDeck(page)
  const asked = page.waitForEvent('dialog')
  await typeIntoTitle(page, 'typed')
  await expect(saveButton(page)).toBeDisabled()
  await page.close({ runBeforeUnload: true })
  const dialog = await asked
  expect(dialog.type()).toBe('beforeunload')
  await dialog.dismiss()
  await expect(page.locator('.slide-text-editor')).toContainText('typed')
})
