import type { FUniver } from '@univerjs/core/facade'
import type {} from '@univerjs/sheets/facade'
import { expect, test, type Page } from '@playwright/test'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { collectDownloads, open, sample } from './editor'

declare global {
  interface Window {
    __genofficeDebugHooks?: boolean
    __genofficeDebug?: { univerAPI: FUniver }
    written: Uint8Array[]
    desktopApi: { saveWorkbookEdits(request: unknown): Promise<unknown> }
  }
}

const BOOK = 'xl/workbook.xml'
const SHEET = 'xl/worksheets/sheet1.xml'

function salesWithName() {
  const parts = unzipSync(sample('sales.xlsx'))
  const book = strFromU8(parts[BOOK]!)
  const named = book.replace(
    '</definedNames>',
    `<definedName name="지점목록">'매출'!$B$2:$B$37</definedName></definedNames>`,
  )
  expect(named).not.toBe(book)
  return Buffer.from(zipSync({ ...parts, [BOOK]: strToU8(named) }))
}

async function openSales(page: Page) {
  await page.addInitScript(() => {
    window.__genofficeDebugHooks = true
    window.written = []
    const NativeWorker = Worker
    window.Worker = class extends NativeWorker {
      constructor(...args: ConstructorParameters<typeof Worker>) {
        super(...args)
        this.addEventListener('message', ({ data }) => {
          if (data.type === 'saved') window.written.push(data.bytes)
        })
      }
    }
  })
  const problems = await open(page, 'sheets', 'sales.xlsx', salesWithName())
  await expect(page.getByText('통합 문서를 모두 로드했습니다').first()).toBeVisible({
    timeout: 30_000,
  })
  await page.locator('canvas[id^=univer-sheet-main-canvas]').click({ position: { x: 300, y: 200 } })
  return problems
}
const insertRowAboveFifth = (page: Page) =>
  page.evaluate(() => {
    window.__genofficeDebug!.univerAPI.getActiveWorkbook()!.getActiveSheet().insertRowsBefore(4, 1)
  })
const select = (page: Page, sheet: string, range: string) =>
  page.evaluate(
    ([sheet, range]) => {
      const book = window.__genofficeDebug!.univerAPI.getActiveWorkbook()!
      const found = book.getSheetByName(sheet)!
      book.setActiveSheet(found)
      found.getRange(range).activate()
    },
    [sheet, range] as const,
  )
const ribbon = async (page: Page, tab: string, command: RegExp) => {
  const button = page.locator('.ribbon').getByRole('button', { name: command }).first()
  if (!(await button.isVisible()))
    await page.locator('.ribbon-tabs').getByRole('button', { name: tab, exact: true }).click()
  await button.click()
}
async function addName(page: Page) {
  await ribbon(page, '수식', /^이름 관리자/)
  const dialog = page.getByRole('dialog', { name: '이름 관리자' })
  await dialog.getByLabel('이름', { exact: true }).fill('새이름')
  await dialog.getByLabel('참조 대상').fill("='매출'!$C$2:$C$10")
  await dialog.getByRole('button', { name: '추가' }).click()
  await expect(dialog.getByRole('cell', { name: '새이름' })).toBeVisible()
  await dialog.getByRole('button', { name: '닫기' }).click()
}
const failSecondStep = (page: Page) =>
  page.evaluate(() => {
    const save = window.desktopApi.saveWorkbookEdits
    let step = 0
    window.desktopApi.saveWorkbookEdits = (request) =>
      ++step === 2 ? Promise.reject(new Error('no room')) : save(request)
  })
const saveOnce = (page: Page) => page.keyboard.press('ControlOrMeta+s')
const versionsWritten = async (page: Page) =>
  Promise.all(
    (await page.evaluate(() => window.written.map((bytes) => bytes.length))).map(async (_, index) =>
      unzipSync(Buffer.from(await page.evaluate((i) => [...window.written[i]!], index))),
    ),
  )

test('Excel: a row in a workbook with names arrives in one file', async ({ page }) => {
  const problems = await openSales(page)
  const files = collectDownloads(page)
  await insertRowAboveFifth(page)
  await saveOnce(page)
  await expect(page.getByText('저장했습니다.').first()).toBeVisible({ timeout: 30_000 })
  expect(await page.evaluate(() => window.written.length)).toBe(2)
  expect(files.map(({ name }) => name)).toEqual(['sales.xlsx'])
  const book = strFromU8(unzipSync(await files[0]!.bytes)[BOOK]!)
  expect(book).toMatch(/name="지점목록"[^>]*>'?매출'?!\$B\$2:\$B\$38</)
  expect(problems).toEqual([])
})

test('Excel: rows, a table, a pivot table and a name arrive together in one file', async ({
  page,
}) => {
  const problems = await openSales(page)
  const files = collectDownloads(page)
  await select(page, '매출', 'A1:F20')
  await ribbon(page, '삽입', /^피벗 테이블/)
  const pivot = page.getByRole('dialog', { name: '피벗 테이블 만들기' })
  await pivot.getByPlaceholder(/^예|^[A-Z]+\d+/).fill('H1')
  await pivot.getByRole('button', { name: '만들기' }).click()
  await expect(pivot).toHaveCount(0)
  await select(page, '요약', 'A1:B4')
  await ribbon(page, '삽입', /^표/)
  await select(page, '매출', 'A5')
  await insertRowAboveFifth(page)
  await addName(page)

  await saveOnce(page)
  await expect(page.getByText('저장했습니다.').first()).toBeVisible({ timeout: 30_000 })
  expect(files.map(({ name }) => name)).toEqual(['sales.xlsx'])
  const [first, last, ...more] = await versionsWritten(page)
  expect(more).toEqual([])
  const received = unzipSync(await files[0]!.bytes)
  expect(received).toEqual(last)
  const names = Object.keys(received)
  expect(names.filter((name) => /^xl\/tables\/[^/]+\.xml$/.test(name))).toHaveLength(1)
  expect(names.filter((name) => /^xl\/pivotTables\/[^/]+\.xml$/.test(name))).toHaveLength(1)
  expect(strFromU8(received[BOOK]!)).toContain('name="새이름"')
  expect(strFromU8(received[BOOK]!)).toContain('name="지점목록"')
  expect(strFromU8(received[SHEET]!)).toContain('<c r="B38"')

  expect(Object.keys(first!).filter((name) => !(name in received))).toEqual([])
  expect(received[SHEET]).toEqual(first![SHEET])
  expect(problems).toEqual([])
})

test('Excel: when the second step fails, the first file arrives with GenOffice’s message', async ({
  page,
}) => {
  await openSales(page)
  const files = collectDownloads(page)
  await insertRowAboveFifth(page)
  await failSecondStep(page)
  await saveOnce(page)
  await expect(page.getByText(/no room/).first()).toBeVisible({ timeout: 30_000 })
  expect(files.map(({ name }) => name)).toEqual(['sales.xlsx'])
  expect(strFromU8(unzipSync(await files[0]!.bytes)[SHEET]!)).toContain('<c r="B38"')
})

test('Excel: Open keeps the workbook when the second step of its save fails', async ({ page }) => {
  await openSales(page)
  await insertRowAboveFifth(page)
  await failSecondStep(page)
  const chooser = page.waitForEvent('filechooser')
  await page.keyboard.press('ControlOrMeta+o')
  await (await chooser).setFiles({ name: 'next.xlsx', mimeType: '', buffer: sample('sales.xlsx') })
  await page.getByRole('dialog').getByRole('button', { name: '저장', exact: true }).click()
  await expect(page.getByText('통합 문서 선택을 취소했습니다').first()).toBeVisible({
    timeout: 30_000,
  })
  await expect(page.getByText(/no room/).first()).toBeVisible()
  const lastRow = await page.evaluate(() =>
    window.__genofficeDebug!.univerAPI.getActiveWorkbook()!.getActiveSheet().getLastRow(),
  )
  expect(lastRow).toBe(37)
})
