import { expect, test, type Page } from '@playwright/test'
import { strFromU8, unzipSync } from 'fflate'
import { LEFT_OUT, REFUSED, anotherApplication, dismiss, message, permit, press } from './clipboard'
import { open, sample, save } from './editor'
import { choose, lookWhenStill } from './menu'

test.describe.configure({ mode: 'default' })

const pictures = (page: Page) => page.locator('.ProseMirror img:not(.ProseMirror-separator)')
const drawn = (page: Page) =>
  pictures(page).evaluateAll(
    (all) => (all as HTMLImageElement[]).filter(({ naturalWidth }) => naturalWidth > 1).length,
  )

async function openReport(page: Page) {
  const problems = await open(page, 'docs', 'report.docx')
  await expect(page.getByText('서부센터는 4월에 지게차')).toBeVisible({ timeout: 30_000 })
  await expect.poll(() => drawn(page)).toBe(3)
  return problems
}
async function toNewLastLine(page: Page) {
  await page.locator('.ProseMirror > p').last().click()
  await page.keyboard.press('End')
  await page.keyboard.press('Enter')
}
const xmlOf = (docx: Uint8Array) => strFromU8(unzipSync(docx)['word/document.xml']!)
const documentXml = async (page: Page) => xmlOf(await save(page))
const before = xmlOf(sample('report.docx'))
const count = (xml: string, pattern: RegExp) => [...xml.matchAll(pattern)].length

test('Word: the last copy is pasted, whichever application it came from', async ({ page }) => {
  const problems = await openReport(page)
  const other = await anotherApplication(page)
  await pictures(page).nth(1).click()
  await press(page, 'c')
  await other.copy('밖에서 <b>굵게</b> 쓴 글')
  await toNewLastLine(page)
  await press(page, 'v')
  await expect(page.locator('.ProseMirror strong, .ProseMirror [style*="bold"]').last()).toHaveText(
    '굵게',
  )
  await other.copyPicture('https://example.com/picture.png')
  await toNewLastLine(page)
  await press(page, 'v')
  await expect.poll(() => drawn(page)).toBe(4)
  const after = await documentXml(page)
  expect(count(after, /<pic:pic[ >]/g)).toBe(count(before, /<pic:pic[ >]/g) + 1)
  expect(after).toMatch(/<w:b\/>(?:(?!<w:t).)*<w:t[^>]*>굵게/s)
  await expect(message(page)).toHaveCount(0)
  expect(problems).toEqual([])
})

test('Word: a passage arrives with its pictures in another tab and another application', async ({
  page,
}) => {
  const problems = await openReport(page)
  const other = await anotherApplication(page)
  await page.locator('.ProseMirror > p').first().click()
  await press(page, 'a')
  await press(page, 'c')
  await expect
    .poll(async () => [...(await other.pasted()).matchAll(/<img [^>]*src="data:image/g)].length)
    .toBe(3)

  const tab = await page.context().newPage()
  const problemsOfTab = await openReport(tab)
  await toNewLastLine(tab)
  await press(tab, 'v')
  await expect.poll(() => drawn(tab)).toBe(6)
  expect(count(await documentXml(tab), /<pic:pic[ >]/g)).toBe(6)
  await expect(message(tab)).toHaveCount(0)
  expect([...problems, ...problemsOfTab]).toEqual([])
})

test('Word: a copied picture is a bitmap in another application', async ({ page }) => {
  await openReport(page)
  const other = await anotherApplication(page)
  await pictures(page).nth(1).click()
  await press(page, 'c')
  await expect.poll(() => other.bitmap()).not.toBeNull()
  const natural = await pictures(page)
    .nth(1)
    .evaluate((img: HTMLImageElement) => ({ width: img.naturalWidth, height: img.naturalHeight }))
  expect(await other.bitmap()).toEqual(natural)
})

test('Word: an object copied in PowerPoint is a picture that is saved', async ({ page }) => {
  const problems = await openReport(page)
  const deck = await page.context().newPage()
  await open(deck, 'slides', 'plan.pptx')
  await expect(deck.locator('.thumb')).toHaveCount(3, { timeout: 30_000 })
  await lookWhenStill(deck)
  const other = await anotherApplication(deck)
  await deck
    .locator('canvas')
    .last()
    .click({ position: { x: 90, y: 90 } })
  await press(deck, 'a')
  await press(deck, 'c')
  await expect.poll(() => other.bitmap()).not.toBeNull()
  await page.bringToFront()
  await toNewLastLine(page)
  await press(page, 'v')
  await expect.poll(() => drawn(page)).toBe(4)
  expect(count(await documentXml(page), /<pic:pic[ >]/g)).toBe(4)
  expect(problems).toEqual([])
})

test('Word: a range of cells becomes a table', async ({ page }) => {
  const problems = await openReport(page)
  const other = await anotherApplication(page)
  await other.copyRange()
  await toNewLastLine(page)
  await press(page, 'v')
  await expect(page.locator('.ProseMirror table').last()).toContainText('1분기')
  const xml = await documentXml(page)
  expect(count(xml, /<w:tbl>/g)).toBe(count(before, /<w:tbl>/g) + 1)
  const table = xml.slice(xml.lastIndexOf('<w:tbl>'))
  for (const text of ['분기', '매출', '1,200', '1,350', '합계']) expect(table).toContain(text)
  expect(table).toContain('<w:gridSpan w:val="2"/>')
  expect(table).toMatch(/<w:vMerge/)
  expect(problems).toEqual([])
})

const PASTES: [string, (page: Page) => Promise<void>][] = [
  [
    'the Paste button',
    (page) => page.locator('.ribbon').getByRole('button', { name: '붙여넣기' }).first().click(),
  ],
  ['the menu', (page) => choose(page, '편집', '붙여넣기')],
  ['Paste and Match Formatting', (page) => choose(page, '편집', '서식 맞춰 붙여넣기')],
]
for (const [place, paste] of PASTES) {
  test(`Word: ${place} pastes after the browser's permission`, async ({ page }) => {
    await permit(page.context())
    const problems = await openReport(page)
    const other = await anotherApplication(page)
    await other.copy('# <b>허락</b>을 받은 글')
    await toNewLastLine(page)
    await paste(page)
    await expect(page.locator('.ProseMirror.doc-page')).toContainText('# 허락을 받은 글')
    const bold = page.locator('.ProseMirror.doc-page strong', { hasText: '허락' })
    await expect(bold).toHaveCount(place === 'Paste and Match Formatting' ? 0 : 1)
    expect(problems).toEqual([])
  })

  test(`Word: ${place} says what to do without the permission`, async ({ page }) => {
    const problems = await openReport(page)
    await pictures(page).nth(1).click()
    await press(page, 'c')
    await toNewLastLine(page)
    await paste(page)
    await dismiss(page, REFUSED)
    expect(await drawn(page)).toBe(3)
    if (place !== 'Paste and Match Formatting') {
      await press(page, 'v')
      await expect.poll(() => drawn(page)).toBe(4)
    }
    expect(problems).toEqual([])
  })
}

test('Word: a picture with only an address is left out with a message', async ({ page }) => {
  await permit(page.context())
  const problems = await openReport(page)
  const other = await anotherApplication(page)
  await other.copy('본문 <img src="https://example.com/picture.png" alt=""> 끝')
  await toNewLastLine(page)
  await press(page, 'v')
  await dismiss(page, LEFT_OUT)
  await other.copy('<img src="https://example.com/alone.png" alt="">')
  for (const paste of [(page: Page) => press(page, 'v'), PASTES[0]![1], PASTES[1]![1]]) {
    await paste(page)
    await dismiss(page, LEFT_OUT)
  }
  await expect(page.locator('.ProseMirror.doc-page')).toContainText('본문')
  expect(await drawn(page)).toBe(3)
  expect(problems).toEqual([])
})

test('Word: the Paste button takes the bitmap that comes with an address', async ({ page }) => {
  await permit(page.context())
  const problems = await openReport(page)
  const other = await anotherApplication(page)
  await other.copyPicture('https://example.com/picture.png')
  await toNewLastLine(page)
  await PASTES[0]![1](page)
  await expect.poll(() => drawn(page)).toBe(4)
  await expect(message(page)).toHaveCount(0)
  expect(problems).toEqual([])
})
