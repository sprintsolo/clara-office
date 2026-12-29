import { expect, test, type Page } from '@playwright/test'
import { strFromU8, unzipSync } from 'fflate'
import { LEFT_OUT, REFUSED, anotherApplication, dismiss, message, permit, press } from './clipboard'
import { open, save, sendSlidesCommand } from './editor'
import { choose, lookWhenStill } from './menu'

test.describe.configure({ mode: 'default' })

const TITLE = { x: 486, y: 300 }
const PICTURE = { x: 642, y: 475 }
const stage = (page: Page) => page.locator('canvas').last()
const thumbs = (page: Page) => page.locator('.thumb')

async function openDeck(page: Page, name = 'plan.pptx', slides = 3) {
  const problems = await open(page, 'slides', name)
  await expect(thumbs(page)).toHaveCount(slides, { timeout: 30_000 })
  await lookWhenStill(page)
  return problems
}
async function openAnotherTab(page: Page) {
  const tab = await page.context().newPage()
  const problems = await openDeck(tab)
  return { tab, problems }
}

const slideXml = async (page: Page, slide = 1) => {
  const parts = unzipSync(await save(page))
  return strFromU8(parts[`ppt/slides/slide${slide}.xml`]!)
}
const count = (xml: string, pattern: RegExp) => [...xml.matchAll(pattern)].length
const texts = (xml: string) => [...xml.matchAll(/<a:t>([^<]*)<\/a:t>/g)].map(([, text]) => text)

test('PowerPoint: the last copy is pasted, whichever application it came from', async ({
  page,
}) => {
  const problems = await openDeck(page)
  const other = await anotherApplication(page)
  await stage(page).click({ position: TITLE })
  await press(page, 'c')
  await expect.poll(() => other.bitmap()).not.toBeNull()
  await other.copy('<b>밖에서</b> 복사한 글')
  await press(page, 'v')
  await lookWhenStill(page)
  await other.copyPicture('https://example.com/picture.png')
  await press(page, 'v')
  await lookWhenStill(page)
  await stage(page).click({ position: TITLE })
  await press(page, 'c')
  await press(page, 'v')
  await lookWhenStill(page)

  const xml = await slideXml(page)
  expect(texts(xml)).toEqual(['사업 계획', '기획팀', '밖에서 복사한 글', '사업 계획'])
  expect(count(xml, /<p:pic>/g)).toBe(1)
  await expect(message(page)).toHaveCount(0)
  expect(problems).toEqual([])
})

test('PowerPoint: Paste Special pastes nothing older than the clipboard', async ({ page }) => {
  await permit(page.context())
  const problems = await openDeck(page)
  const other = await anotherApplication(page)
  await stage(page).click({ position: TITLE })
  await press(page, 'c')
  await expect.poll(() => other.bitmap()).not.toBeNull()
  await choose(page, '편집', '선택하여 붙여넣기…')
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('option').first()).toBeVisible()
  await other.copy('나중에 복사한 글')
  await dialog.getByRole('option').first().dblclick()
  await expect(dialog).toHaveCount(0)
  await sendSlidesCommand(page, 'new-slide')
  await expect(thumbs(page)).toHaveCount(4)
  expect(texts(await slideXml(page))).toEqual(['사업 계획', '기획팀'])
  expect(problems).toEqual([])
})

test('PowerPoint: a paste right after a copy is of that copy', async ({ page }) => {
  const problems = await openDeck(page)
  const other = await anotherApplication(page)
  await other.copy('먼저 복사한 글')
  await stage(page).click({ position: TITLE })
  await press(page, 'c')
  await press(page, 'v')
  await lookWhenStill(page)
  expect(texts(await slideXml(page))).toEqual(['사업 계획', '기획팀', '사업 계획'])
  expect(problems).toEqual([])
})

test('PowerPoint: objects go to a deck in another tab and stay objects', async ({ page }) => {
  const problems = await openDeck(page)
  const other = await anotherApplication(page)
  await thumbs(page).nth(1).click()
  await lookWhenStill(page)
  await stage(page).click({ position: PICTURE })
  await press(page, 'a')
  await press(page, 'c')
  await expect.poll(() => other.bitmap()).not.toBeNull()

  const { tab, problems: problemsOfTab } = await openAnotherTab(page)
  await press(tab, 'v')
  await lookWhenStill(tab)
  const parts = unzipSync(await save(tab))
  const xml = strFromU8(parts['ppt/slides/slide1.xml']!)
  expect(texts(xml)).toEqual(['사업 계획', '기획팀', '올해 할 일', '재고 관리를 새로 만든다'])
  expect(count(xml, /<p:pic>/g)).toBe(1)
  const relationships = strFromU8(parts['ppt/slides/_rels/slide1.xml.rels']!)
  expect(relationships).toMatch(/Target="\.\.\/media\/image1\.png"/)
  expect([...problems, ...problemsOfTab]).toEqual([])
})

test('PowerPoint: slides go to a deck in another tab, from the keyboard and from the menu', async ({
  page,
}) => {
  await permit(page.context())
  const problems = await openDeck(page)
  await thumbs(page).nth(1).click()
  await press(page, 'c')
  await lookWhenStill(page)

  const { tab, problems: problemsOfTab } = await openAnotherTab(page)
  await thumbs(tab).nth(2).click()
  await press(tab, 'v')
  await expect(thumbs(tab)).toHaveCount(4)
  await thumbs(tab).nth(0).click({ button: 'right' })
  await tab.getByRole('button', { name: '붙여넣기', exact: true }).last().click()
  await expect(thumbs(tab)).toHaveCount(5)

  const parts = unzipSync(await save(tab))
  const slides = Object.keys(parts).filter((name) => /^ppt\/slides\/[^/]+\.xml$/.test(name))
  expect(slides).toHaveLength(5)
  const copies = slides.filter((name) => strFromU8(parts[name]!).includes('올해 할 일'))
  expect(copies).toHaveLength(3)
  expect([...problems, ...problemsOfTab]).toEqual([])
})

test('PowerPoint: a copied object is a picture in another application', async ({ page }) => {
  await openDeck(page)
  const other = await anotherApplication(page)
  await stage(page).click({ position: TITLE })
  await press(page, 'c')
  await expect.poll(() => other.bitmap()).not.toBeNull()
  expect(await other.types()).toEqual(['text/html', 'image/png'])
  expect((await other.bitmap())!.width).toBeGreaterThan(100)
  expect(await other.pasted()).toMatch(/<img [^>]*src="data:image\/png;base64,/)
})

test('PowerPoint: a range of cells becomes a table', async ({ page }) => {
  const problems = await openDeck(page)
  const other = await anotherApplication(page)
  await other.copyRangeWithPicture()
  await press(page, 'v')
  await lookWhenStill(page)
  expect(await slideXml(page)).toMatch(/<a:tbl>/)
  await press(page, 'z')
  await other.copyRange()
  await press(page, 'v')
  await lookWhenStill(page)
  const xml = await slideXml(page)
  const [table] = /<a:tbl>.*<\/a:tbl>/s.exec(xml)!
  expect(texts(table).filter(Boolean)).toEqual(['분기', '매출', '1분기', '1,200', '1,350', '합계'])
  expect([...table.matchAll(/<a:gridCol w="(\d+)"/g)].map(([, width]) => Number(width))).toEqual([
    1143000, 571500,
  ])
  expect(table).toMatch(/<a:rPr[^>]* b="1"[^>]*>(?:(?!<a:t>).)*<a:t>분기/s)
  expect(table).toContain('<a:srgbClr val="FFFF00"/>')
  expect(table).toMatch(/algn="r".*<a:srgbClr val="FF0000"\/>.*1,200/s)
  expect(table).toMatch(/<a:tc rowSpan="2">.*1분기.*<a:tc vMerge="1">/s)
  expect(table).toMatch(/<a:tc gridSpan="2">.*합계.*<a:tc hMerge="1">/s)
  expect(problems).toEqual([])
})

const PASTES: [string, (page: Page) => Promise<void>][] = [
  [
    'the Paste button',
    (page) => page.locator('.ribbon').getByRole('button', { name: '붙여넣기' }).first().click(),
  ],
  ['the menu', (page) => choose(page, '편집', '붙여넣기')],
]
for (const [place, paste] of PASTES) {
  test(`PowerPoint: ${place} pastes after the browser's permission`, async ({ page }) => {
    await permit(page.context())
    const problems = await openDeck(page)
    const other = await anotherApplication(page)
    await other.copy('허락을 받은 글')
    await paste(page)
    await lookWhenStill(page)
    expect(texts(await slideXml(page))).toContain('허락을 받은 글')
    expect(problems).toEqual([])
  })

  test(`PowerPoint: ${place} says what to do without the permission, and pastes nothing older`, async ({
    page,
  }) => {
    const problems = await openDeck(page)
    await stage(page).click({ position: TITLE })
    await press(page, 'c')
    await lookWhenStill(page)
    await paste(page)
    await dismiss(page, REFUSED)
    await sendSlidesCommand(page, 'new-slide')
    await expect(thumbs(page)).toHaveCount(4)
    expect(texts(await slideXml(page))).toEqual(['사업 계획', '기획팀'])
    expect(problems).toEqual([])
  })
}

test('PowerPoint: a picture with only an address is left out with a message', async ({ page }) => {
  const problems = await openDeck(page)
  const other = await anotherApplication(page)
  await other.copy('본문 <b>굵게</b> <img src="https://example.com/picture.png" alt=""> 끝')
  await press(page, 'v')
  await dismiss(page, LEFT_OUT)
  await lookWhenStill(page)
  await stage(page).dblclick({ position: TITLE })
  await expect(page.locator('.slide-text-editor')).toBeVisible()
  await press(page, 'v')
  await dismiss(page, LEFT_OUT)
  await page.keyboard.press('Escape')
  const xml = await slideXml(page)
  expect(xml).not.toContain('<p:pic>')
  expect(texts(xml).join('')).toContain('본문')
  expect(xml).toMatch(/<a:rPr[^>]* b="1"[^>]*>(?:(?!<a:t>).)*<a:t>굵게/s)
  expect(problems).toEqual([])
})
