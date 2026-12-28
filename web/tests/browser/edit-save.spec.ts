import { expect, test } from '@playwright/test'
import { changedParts, compose, open, sample, save } from './editor'

test('Excel: Hangul typed over a selected cell is saved, the rest stays', async ({ page }) => {
  const problems = await open(page, 'sheets', 'sales.xlsx')
  await expect(page.getByText('통합 문서를 모두 로드했습니다').first()).toBeVisible({
    timeout: 30_000,
  })
  // One click selects a cell; the typing itself has to open it. Cell sizes depend on the fonts of
  // the machine, so the name box says which cell it was.
  await page.locator('canvas[id^=univer-sheet-main-canvas]').click({ position: { x: 110, y: 97 } })
  const address = await page.locator('[data-u-comp=defined-name] input').inputValue()
  expect(address).toMatch(/^[A-Z]+\d+$/)
  await compose(page, [
    [['ㅎ', '하', '한'], '한'],
    [['ㄱ', '그', '글'], '글'],
  ])
  await page.keyboard.press('Enter')

  const { changed, before, after } = changedParts(sample('sales.xlsx'), await save(page))
  expect(changed).toEqual(['xl/styles.xml', 'xl/worksheets/sheet1.xml'])
  const sheet = 'xl/worksheets/sheet1.xml'
  const cell = new RegExp(`<c r="${address}".*?</c>`, 's')
  expect(cell.exec(after(sheet))![0]).toContain('>한글<')
  expect(after(sheet).replace(cell, '')).toBe(before(sheet).replace(cell, ''))
  expect(problems).toEqual([])
})

test('PowerPoint: a title edit changes that slide only', async ({ page }) => {
  const problems = await open(page, 'slides', 'plan.pptx')
  await expect(page.getByText('plan.pptx').first()).toBeVisible({ timeout: 30_000 })
  const stage = page.locator('canvas').last()
  await stage.dblclick({ position: { x: 486, y: 300 } })
  await page.locator('.slide-text-editor').evaluate((el) => {
    const range = document.createRange()
    range.selectNodeContents(el)
    range.collapse(false)
    const sel = window.getSelection()!
    sel.removeAllRanges()
    sel.addRange(range)
  })
  await compose(page, [[['ㅅ', '새'], '새']])
  await page.keyboard.press('Escape')

  const { changed, before, after } = changedParts(sample('plan.pptx'), await save(page))
  expect(changed).toEqual(['ppt/slides/slide1.xml'])
  const texts = (xml: string) => [...xml.matchAll(/<a:t>(.*?)<\/a:t>/gs)].map((match) => match[1]!)
  const [was, is] = [before, after].map((read) => texts(read('ppt/slides/slide1.xml')))
  expect(was).toEqual(['사업 계획', '기획팀'])
  expect(is).toEqual(['사업 계획새', '기획팀'])
  expect(problems).toEqual([])
})
