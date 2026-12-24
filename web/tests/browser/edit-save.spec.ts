import { readFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'
import { strFromU8, unzipSync } from 'fflate'

const sample = (name: string) => readFileSync(new URL(`../samples/${name}`, import.meta.url))

/** Opens a sample. `problems` collects page errors and every request that leaves the site. */
async function open(page: Page, editor: string, name: string, bytes = sample(name)) {
  const problems: string[] = []
  page.on('pageerror', (error) => problems.push(`page error: ${error.message}`))
  page.on('request', (request) => {
    const url = new URL(request.url())
    if (/^(https?|wss?):$/.test(url.protocol) && url.hostname !== 'localhost')
      problems.push(url.href)
  })
  await page.route(
    (url) => url.pathname === `/samples/${name}`,
    (route) => route.fulfill({ body: bytes }),
  )
  await page.goto(`/${editor}.html?lang=ko&file=/samples/${name}`)
  return problems
}

/** Types Hangul the way an input method does: compose, then commit. */
async function compose(page: Page, syllables: [steps: string[], done: string][]) {
  const cdp = await page.context().newCDPSession(page)
  for (const [steps, done] of syllables) {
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
}

async function save(page: Page): Promise<Buffer> {
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: /^저장 ?\(/ }).click(),
  ])
  return readFileSync(await download.path())
}

function changedParts(before: Buffer, after: Buffer) {
  const [a, b] = [unzipSync(before), unzipSync(after)]
  const names = new Set([...Object.keys(a), ...Object.keys(b)].filter((n) => !n.endsWith('/')))
  const same = (n: string) => a[n] && b[n] && Buffer.from(a[n]).equals(b[n])
  return {
    changed: [...names].filter((n) => !same(n)).sort(),
    read: (n: string) => strFromU8(b[n]!),
  }
}

test('Excel: Hangul typed over a selected cell is saved, the rest stays', async ({ page }) => {
  const problems = await open(page, 'sheets', 'sales.xlsx')
  await expect(page.getByText('통합 문서를 모두 로드했습니다').first()).toBeVisible({
    timeout: 30_000,
  })
  // Cell B6. One click selects it; the typing itself has to open the cell.
  await page.locator('canvas[id^=univer-sheet-main-canvas]').click({ position: { x: 110, y: 97 } })
  await compose(page, [
    [['ㅎ', '하', '한'], '한'],
    [['ㄱ', '그', '글'], '글'],
  ])
  await page.keyboard.press('Enter')

  const { changed, read } = changedParts(sample('sales.xlsx'), await save(page))
  expect(changed).toEqual(['xl/styles.xml', 'xl/worksheets/sheet1.xml'])
  const cell = /<c r="B6".*?<\/c>/s.exec(read('xl/worksheets/sheet1.xml'))![0]
  expect(cell).toContain('>한글<')
  expect(problems).toEqual([])
})

test('PowerPoint: a title edit changes that slide only', async ({ page }) => {
  const problems = await open(page, 'slides', 'plan.pptx')
  await expect(page.getByText('plan.pptx').first()).toBeVisible({ timeout: 30_000 })
  const stage = page.locator('canvas').last()
  await stage.dblclick({ position: { x: 486, y: 300 } })
  await compose(page, [[['ㅅ', '새'], '새']])
  await page.keyboard.press('Escape')

  const { changed, read } = changedParts(sample('plan.pptx'), await save(page))
  expect(changed).toEqual(['ppt/slides/slide1.xml'])
  expect(read('ppt/slides/slide1.xml')).toContain('새')
  expect(problems).toEqual([])
})
