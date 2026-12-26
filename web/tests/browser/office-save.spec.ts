import { randomBytes } from 'node:crypto'
import { expect, test, type Page } from '@playwright/test'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import {
  collectDownloads,
  mainProcessBackingStorage,
  open,
  pretendToBeOn,
  press,
  sample,
  save,
  sendSlidesCommand,
} from './editor'
import { choose, menus } from './menu'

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

const rename = (bytes: Buffer, part: string, from: string, to: string) => {
  const parts = unzipSync(bytes)
  const xml = strFromU8(parts[part]!)
  expect(xml).toContain(from)
  return Buffer.from(zipSync({ ...parts, [part]: strToU8(xml.replace(from, to)) }))
}

const EDITORS = {
  Excel: {
    openSample: openWorkbook,
    begin: selectCell,
    type: typeIntoCell,
    part: SHEET,
    composedText: '>한<',
    file: 'sales.xlsx',
    openLabel: '통합 문서 열기…',
    another: rename(sample('sales.xlsx'), BOOK, 'name="요약"', 'name="다음장"'),
    contentOfAnother: '다음장',
  },
  PowerPoint: {
    openSample: openDeck,
    begin: editTitle,
    type: typeIntoTitle,
    part: SLIDE,
    composedText: '<a:t>사업 계획한</a:t>',
    file: 'plan.pptx',
    openLabel: '열기…',
    another: sample('plan.pptx'),
    contentOfAnother: 'next-plan.pptx',
  },
}

async function pickToOpen(page: Page, openLabel: string, name: string, buffer: Buffer) {
  const chooser = page.waitForEvent('filechooser')
  await choose(page, '파일', openLabel)
  await (await chooser).setFiles({ name, mimeType: '', buffer })
}

for (const [
  editor,
  { openSample, begin, type, part, composedText, file, openLabel, another, contentOfAnother },
] of Object.entries(EDITORS)) {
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
        const files = collectDownloads(page)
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
    const files = collectDownloads(page)
    await begin(page)
    const ime = await page.context().newCDPSession(page)
    for (const text of ['ㅎ', '하', '한'])
      await ime.send('Input.imeSetComposition', { text, selectionStart: 1, selectionEnd: 1 })
    await press(page, [await commandKey(page)], 'ㄴ', 'KeyS')
    await expect.poll(() => files.length).toBe(1)
    expect(partOf(await files[0]!.bytes, part)).toContain(composedText)
  })

  test(`${editor}: a save key that is held down saves once`, async ({ page }) => {
    await openSample(page)
    const files = collectDownloads(page)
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
    const files = collectDownloads(page)
    await type(page, 'typed')
    const pickAnother = () => pickToOpen(page, openLabel, `next-${file}`, another)
    const isOpen = page.getByText(contentOfAnother).first()

    await pickAnother()
    await question(page).getByRole('button', { name: '취소' }).click()
    await expect(question(page)).toHaveCount(0)

    await pickAnother()
    await expect(question(page)).toBeVisible()
    await expect(isOpen).toHaveCount(0)
    expect(files).toEqual([])
    await question(page).getByRole('button', { name: '저장', exact: true }).click()
    await expect(isOpen).toBeVisible({ timeout: 30_000 })
    await expect(saveButton(page)).toBeDisabled()
    expect(files.map(({ name }) => name)).toEqual([file])
    expect(partOf(await files[0]!.bytes, part)).toContain('typed')
    expect(problems).toEqual([])
  })
}

const question = (page: Page) => page.getByRole('dialog').filter({ hasText: '저장하지 않은 변경' })

test('PowerPoint: a recent file asks about unsaved edits, and discards them when told to', async ({
  page,
}) => {
  await openDeck(page)
  const files = collectDownloads(page)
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

const NOTES_ON_THE_PAGE = '.notes-page-text'
const TEXT_LEFT_OPEN: Record<string, { type(page: Page): Promise<unknown>; part: string }> = {
  'while it is being typed': {
    type: (page) => typeIntoTitle(page, 'typed'),
    part: SLIDE,
  },
  'while the size of its letters is picked': {
    type: async (page) => {
      await typeIntoTitle(page, 'typed')
      await page.locator('input[data-tip="글꼴 크기(pt)"]').focus()
      await expect(page.locator('.slide-text-editor')).toContainText('typed')
    },
    part: SLIDE,
  },
  'after a look at the menu': {
    type: async (page) => {
      await typeIntoTitle(page, 'typed')
      await page.keyboard.press('F10')
      await expect(menus(page)).toHaveCount(1)
      await page.keyboard.press('Escape')
      await expect(menus(page)).toHaveCount(0)
    },
    part: SLIDE,
  },
  'on the notes page': {
    type: async (page) => {
      await sendSlidesCommand(page, 'view-notes')
      await page.locator(NOTES_ON_THE_PAGE).click()
      await page.keyboard.type('typed')
    },
    part: 'ppt/notesSlides/notesSlide1.xml',
  },
}
for (const [when, { type, part }] of Object.entries(TEXT_LEFT_OPEN))
  test(`PowerPoint: text is not lost by closing or opening ${when}`, async ({ page }) => {
    await openDeck(page)
    const files = collectDownloads(page)
    await type(page)
    const asked = page.waitForEvent('dialog')
    await page.close({ runBeforeUnload: true })
    const dialog = await asked
    expect(dialog.type()).toBe('beforeunload')
    await dialog.dismiss()
    await pickToOpen(page, '열기…', 'next-plan.pptx', sample('plan.pptx'))
    await question(page).getByRole('button', { name: '저장', exact: true }).click()
    await expect(page.getByText('next-plan.pptx').first()).toBeVisible({ timeout: 30_000 })
    expect(files).toHaveLength(1)
    expect(partOf(await files[0]!.bytes, part)).toContain('typed')
  })

test('Excel: saving again and again does not keep another copy of the workbook', async ({
  page,
}) => {
  const padding = 12_000_000
  const random = Buffer.concat(Array.from({ length: padding / 60_000 }, () => randomBytes(60_000)))
  const parts = unzipSync(sample('sales.xlsx'))
  await openWorkbook(
    page,
    Buffer.from(zipSync({ ...parts, 'customXml/padding.bin': [random, { level: 0 }] })),
  )
  const saveEdit = async (text: string) => {
    await typeIntoCell(page, text)
    const saved = unzipSync(await save(page))['customXml/padding.bin']!
    expect(random.equals(saved)).toBe(true)
    await expect(saveButton(page)).toBeDisabled()
  }
  await saveEdit('1')
  const held = () => mainProcessBackingStorage(page, 'sheets')
  const afterFirst = await held()
  expect(afterFirst).toBeGreaterThan(padding)
  await saveEdit('2')
  await saveEdit('3')
  await expect.poll(held).toBeLessThan(afterFirst + padding / 2)
})
