import { expect, test, type Page } from '@playwright/test'
import { strFromU8, unzipSync } from 'fflate'
import { compose, open, save } from './editor'

const HANGUL: [string[], string][] = [
  [['ㅎ', '하', '한'], '한'],
  [['ㄱ', '그', '글'], '글'],
]
const CELL_TWO: [string[], string][] = [
  [['ㅍ', '표'], '표'],
  [['ㅋ', '카', '칸'], '칸'],
]

const slideTexts = (file: Buffer, part: string) => {
  const xml = strFromU8(unzipSync(file)[part]!)
  return [...xml.matchAll(/<a:t>(.*?)<\/a:t>/gs)].map((match) => match[1]!)
}

async function openSlides(page: Page) {
  const problems = await open(page, 'slides', 'plan.pptx')
  await expect(page.getByText('plan.pptx').first()).toBeVisible({ timeout: 30_000 })
  await expect(page.locator('.thumb')).toHaveCount(3, { timeout: 30_000 })
  return problems
}

async function openSheets(page: Page) {
  const problems = await open(page, 'sheets', 'sales.xlsx')
  await expect(page.getByText('통합 문서를 모두 로드했습니다').first()).toBeVisible({
    timeout: 30_000,
  })
  return problems
}

async function pressEnterWhileComposing(
  page: Page,
  settled: [string[], string][],
  pendingSteps: string[],
  pendingDone: string,
) {
  const cdp = await page.context().newCDPSession(page)
  for (const [steps, done] of settled) {
    for (const text of steps) {
      await cdp.send('Input.dispatchKeyEvent', {
        type: 'rawKeyDown',
        key: 'Process',
        windowsVirtualKeyCode: 229,
      })
      await cdp.send('Input.imeSetComposition', {
        text,
        selectionStart: text.length,
        selectionEnd: text.length,
      })
    }
    await cdp.send('Input.insertText', { text: done })
  }
  for (const text of pendingSteps) {
    await cdp.send('Input.dispatchKeyEvent', {
      type: 'rawKeyDown',
      key: 'Process',
      windowsVirtualKeyCode: 229,
    })
    await cdp.send('Input.imeSetComposition', {
      text,
      selectionStart: text.length,
      selectionEnd: text.length,
    })
  }
  await cdp.send('Input.dispatchKeyEvent', {
    type: 'rawKeyDown',
    key: 'Enter',
    code: 'Enter',
    windowsVirtualKeyCode: 229,
  })
  await cdp.send('Input.insertText', { text: pendingDone })
  await cdp.send('Input.dispatchKeyEvent', {
    type: 'keyUp',
    key: 'Enter',
    code: 'Enter',
    windowsVirtualKeyCode: 13,
  })
  await cdp.detach()
}

test('PowerPoint: Hangul typed right after a title, text box, new box or table cell opens is whole', async ({
  page,
}) => {
  const problems = await openSlides(page)
  const stage = page.locator('canvas').last()
  const box = (await stage.boundingBox())!

  await stage.dblclick({ position: { x: 486, y: 300 } })
  await expect(page.locator('.slide-text-editor')).toBeVisible()
  await compose(page, HANGUL)
  await page.keyboard.press('Escape')

  await page.getByRole('button', { name: '삽입', exact: true }).click()
  await page
    .getByRole('button', { name: /텍스트 상자/ })
    .first()
    .click()
  await page.mouse.move(box.x + 120, box.y + 120)
  await page.mouse.down()
  await page.mouse.move(box.x + 360, box.y + 200, { steps: 5 })
  await page.mouse.up()
  await expect(page.locator('.slide-text-editor')).toBeVisible()
  await compose(page, HANGUL)
  await page.keyboard.press('Escape')

  await page.locator('.thumb').nth(1).click()
  await stage.dblclick({
    position: { x: Math.round(box.width * 0.8), y: Math.round(box.height * 0.48) },
  })
  await expect(page.locator('.slide-text-editor')).toBeVisible()
  await compose(page, HANGUL)
  await page.keyboard.press('Escape')

  await page
    .getByRole('button', { name: /새 슬라이드/ })
    .first()
    .click()
  await expect(page.locator('.thumb')).toHaveCount(4)
  await page.getByRole('button', { name: '표', exact: true }).click()
  await page.locator('.rb-table-grid .rb-table-cell').nth(11).click()
  await expect(page.getByText('2 × 2 표를 삽입했습니다')).toBeVisible()
  const stageRel = (await page.locator('.stage-rel').first().boundingBox())!
  await page.mouse.dblclick(stageRel.x + stageRel.width * 0.35, stageRel.y + stageRel.height * 0.14)
  await expect(page.locator('.slide-text-editor')).toBeVisible()
  await compose(page, HANGUL)
  await page.keyboard.press('Tab')
  await expect(page.locator('.slide-text-editor')).toHaveText('')
  await compose(page, CELL_TWO)
  await page.keyboard.press('Escape')
  await expect(page.locator('.slide-text-editor')).toHaveCount(0)

  const saved = await save(page)
  expect(slideTexts(saved, 'ppt/slides/slide1.xml')).toEqual(['한글 ', '계획', '기획팀', '한글'])
  expect(slideTexts(saved, 'ppt/slides/slide2.xml')).toEqual([
    '올해 할 일',
    '재고 관리를 새로 만든다한글',
  ])
  expect(slideTexts(saved, 'ppt/slides/slide4.xml')).toEqual(['한글', '표칸'])
  expect(problems).toEqual([])
})

test('PowerPoint: Hangul typed with a shape selected is whole', async ({ page }) => {
  const problems = await openSlides(page)
  const stage = page.locator('canvas').last()

  await stage.click({ position: { x: 486, y: 300 } })
  await expect(page.locator('.slide-text-editor')).toHaveCount(0)
  await compose(page, HANGUL)
  await expect(page.locator('.slide-text-editor')).toBeVisible()
  await page.keyboard.press('Escape')

  const saved = await save(page)
  expect(slideTexts(saved, 'ppt/slides/slide1.xml')).toEqual(['한글', '기획팀'])
  expect(problems).toEqual([])
})

test('PowerPoint: English, Chinese and Japanese input behave as before', async ({ page }) => {
  const problems = await openSlides(page)

  const stageRel = (await page.locator('.stage-rel').first().boundingBox())!
  await page.mouse.click(stageRel.x + stageRel.width * 0.72, stageRel.y + stageRel.height * 0.42)
  await page.keyboard.type('Roadmap')
  await expect(page.locator('.slide-text-editor')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.locator('.slide-text-editor')).toHaveCount(0)
  await expect(page.getByRole('button', { name: /^저장 ?\(/ })).toBeEnabled()

  await page.keyboard.press('F2')
  await expect(page.locator('.slide-text-editor')).toBeVisible()
  await page.keyboard.type(' ')
  await compose(page, [
    [['n', 'ni', '你'], '你'],
    [['h', 'ha', 'hao', '好'], '好'],
    [['に', 'にほ', 'にほん', '日本'], '日本'],
  ])
  await page.keyboard.press('Escape')
  await expect(page.locator('.slide-text-editor')).toHaveCount(0)

  await page.mouse.click(stageRel.x + stageRel.width * 0.72, stageRel.y + stageRel.height * 0.6)
  await compose(page, [
    [['z', 'zh', '中'], '中'],
    [['g', 'gu', 'guo', '国'], '国'],
  ])
  await expect(page.locator('.slide-text-editor')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.locator('.slide-text-editor')).toHaveCount(0)

  const saved = await save(page)
  expect(slideTexts(saved, 'ppt/slides/slide1.xml')).toEqual(['Roadmap 你好日本', '中国'])
  expect(problems).toEqual([])
})

test('Excel and PowerPoint: Enter while composing in find or dialog fields neither doubles nor closes', async ({
  page,
}) => {
  const sheetProblems = await openSheets(page)
  await page.locator('canvas[id^=univer-sheet-main-canvas]').click({ position: { x: 110, y: 97 } })
  await page.keyboard.press('ControlOrMeta+f')
  const sheetFind = page.locator('.find-replace-panel input').first()
  await expect(sheetFind).toBeVisible()
  await sheetFind.focus()
  await pressEnterWhileComposing(page, [[['ㄷ', '도', '동'], '동']], ['ㅂ', '부'], '부')
  await expect(sheetFind).toHaveValue('동부')
  await page.keyboard.press('Enter')
  await expect(page.locator('.find-replace-panel')).toContainText('12개 중')
  await expect(sheetFind).toHaveValue('동부')
  expect(sheetProblems).toEqual([])

  const slideProblems = await openSlides(page)
  await page.keyboard.press('ControlOrMeta+f')
  const slideFind = page.locator('.find-panel input').first()
  await expect(slideFind).toBeVisible()
  await slideFind.focus()
  await pressEnterWhileComposing(page, [[['ㄱ', '계'], '계']], ['ㅎ', '호', '회', '획'], '획')
  await expect(slideFind).toHaveValue('계획')
  await expect(page.locator('.find-panel-status')).toContainText('1개 중 0번째')
  await page.keyboard.press('Enter')
  await expect(page.locator('.find-panel-status')).toContainText('1개 중 1번째')
  await page.keyboard.press('Escape')

  await page.keyboard.press('ControlOrMeta+Shift+s')
  const dialog = page.locator('dialog.co-dialog')
  await expect(dialog).toBeVisible()
  const nameInput = dialog.locator('input[type=text]')
  await nameInput.fill('')
  await pressEnterWhileComposing(page, [[['ㅅ', '새'], '새']], ['ㄱ', '그', '글'], '글')
  await expect(dialog).toBeVisible()
  await expect(nameInput).toHaveValue('새글')

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.keyboard.press('Enter'),
  ])
  expect(download.suggestedFilename()).toBe('새글.pptx')
  await expect(dialog).toHaveCount(0)
  expect(slideProblems).toEqual([])
})
