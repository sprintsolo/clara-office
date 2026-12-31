import { expect, test, type Locator, type Page } from '@playwright/test'
import { PDFArray, PDFDocument, PDFName, PDFString, StandardFonts, rgb } from 'pdf-lib'
import { asksForAppearances, linesIn } from '../pdf-fields'
import { collectDownloads, compose, open } from './editor'
import {
  correct,
  goTo,
  GUIDE,
  isReady,
  kindsOfChangedObjects,
  tab,
  textOf,
  tool,
  valuesIn,
} from './pdf'

const HONG: Parameters<typeof compose>[1] = [
  [['ㅎ', '호', '홍'], '홍'],
  [['ㄱ', '기', '길'], '길'],
  [['ㄷ', '도', '동'], '동'],
]
const field = (page: Page, name: string) => page.getByTitle(name, { exact: true })
const notice = (page: Page, words: RegExp) => expect(page.getByText(words).first()).toBeVisible()

async function openPdf(page: Page, bytes: Buffer | Uint8Array = GUIDE.bytes) {
  const problems = await open(page, 'pdf', GUIDE.name, Buffer.from(bytes), '', 'en')
  await isReady(page)
  return problems
}

function fontsAskedFor(page: Page): string[] {
  const names: string[] = []
  page.context().on('request', (request) => {
    const [, name] = /assets\/([A-Za-z]+-[A-Za-z]+)[^/]*\.(?:ttf|gz)$/.exec(request.url()) ?? []
    if (name) names.push(name)
  })
  return names
}

function saver(page: Page) {
  const downloads = collectDownloads(page)
  return async (ask = () => page.keyboard.press('ControlOrMeta+s')) => {
    const before = downloads.length
    await ask()
    await expect.poll(() => downloads.length).toBe(before + 1)
    await expect(page.getByText('Saving…')).toHaveCount(0)
    return downloads.at(-1)!.bytes
  }
}

async function paperForm(): Promise<Uint8Array> {
  const pdf = await PDFDocument.create()
  const page = pdf.addPage([595, 842])
  const font = await pdf.embedFont(StandardFonts.Helvetica)
  for (const [index, name] of ['Name', 'Team', 'City'].entries()) {
    const y = 760 - 40 * index
    page.drawText(name, { x: 50, y, size: 12, font })
    page.drawRectangle({
      x: 120,
      y: y - 10,
      width: 300,
      height: 28,
      borderColor: rgb(0, 0, 0),
      borderWidth: 1,
    })
  }
  return pdf.save()
}

async function rectangleOf(bytes: Uint8Array, name: string) {
  const form = (await PDFDocument.load(bytes)).getForm()
  return form.getField(name).acroField.getWidgets()[0]!.getRectangle()
}

test('a form is filled in in Korean, and its values are in the file after each save', async ({
  page,
}) => {
  const fonts = fontsAskedFor(page)
  const save = saver(page)
  const problems = await openPdf(page)
  await goTo(page, 4)
  await field(page, 'name').click()
  await page.waitForLoadState('networkidle')
  expect(fonts).toEqual([])

  await compose(page, HONG)
  await expect(field(page, 'name')).toHaveValue('홍길동')
  const first = await save()
  expect(fonts).toContain('ClaraSansKR-Regular')
  await page.locator('.pdf-form-checkbox').click()
  const second = await save()
  for (const [before, after] of [
    [GUIDE.bytes, first],
    [first, second],
  ] as const) {
    expect(after.subarray(0, before.length).equals(before)).toBe(true)
    expect(await kindsOfChangedObjects(before, after)).toEqual(['with /FT /Kids /T /DA', 'Widget'])
  }
  for (const saved of [first, second]) {
    expect((await valuesIn(saved)).name).toBe('홍길동')
    expect(await linesIn(saved, 'name')).toEqual(['홍길동'])
    expect(await asksForAppearances(saved)).toBe(false)
  }
  expect(fonts.filter((name) => name === 'ClaraSansKR-Regular')).toHaveLength(1)
  expect(problems).toEqual([])
})

test('text between the fields of a page is corrected in Korean, and found', async ({ page }) => {
  const save = saver(page)
  const problems = await openPdf(page)
  await goTo(page, 4)
  await correct(page, page, 'Fill in the form', '양식을 채워 ㈜빵집 계산대에 두세요 ㎡ ① 漢字')
  const saved = await save()
  expect(await textOf(saved, 4)).toContain('양식을 채워 ㈜빵집 계산대에 두세요 ㎡ ① 漢字')
  await page.keyboard.press('ControlOrMeta+f')
  await page.locator('.pdf-search-input').fill('빵집')
  await expect(page.locator('.pdf-search-count')).toHaveText(/1.*1/)
  expect(problems).toEqual([])
})

test('the fields of GenOffice still cover the text of their page', async ({ page }) => {
  await openPdf(page)
  await goTo(page, 4)
  const line = page.locator('.textLayer span', { hasText: 'Fill in the form' }).first()
  await line.scrollIntoViewIfNeeded()
  const { x, y, height } = (await line.boundingBox())!
  const layerAt = () =>
    page.evaluate(
      ([left, top]) =>
        document.elementFromPoint(left!, top!)?.closest('.pdf-form-layer, .textLayer')?.className,
      [x + 5, y + height / 2],
    )
  expect(await layerAt()).toContain('textLayer')
  const removed = await page.evaluate(() => {
    const isOurs = (rule: CSSRule) =>
      /^\.pdf-form-layer( > \*)? \{ pointer-events: (none|auto); \}$/.test(rule.cssText)
    return [...document.styleSheets].reduce((count, sheet) => {
      const ours = [...sheet.cssRules].flatMap((rule, index) => (isOurs(rule) ? [index] : []))
      for (const index of ours.reverse()) sheet.deleteRule(index)
      return count + ours.length
    }, 0)
  })
  expect(removed).toBe(2)
  expect(await layerAt()).toBe('pdf-form-layer')
})

test('a letter without a font is refused with its field, and the values stay', async ({ page }) => {
  const save = saver(page)
  const downloads = collectDownloads(page)
  await openPdf(page)
  await goTo(page, 4)
  await field(page, 'name').fill('홍길동 😀')
  await page.keyboard.press('ControlOrMeta+s')
  await notice(page, /No font can draw this text.*name: 😀/)
  expect(downloads).toHaveLength(0)
  await expect(field(page, 'name')).toHaveValue('홍길동 😀')
  await field(page, 'name').fill('홍길동')
  expect(await linesIn(await save(), 'name')).toEqual(['홍길동'])
})

test('a font that does not arrive stops the save, and the next one succeeds', async ({ page }) => {
  const save = saver(page)
  const downloads = collectDownloads(page)
  await openPdf(page)
  await goTo(page, 4)
  await field(page, 'name').fill('홍길동')
  await page.route(/ClaraSansKR/, (route) => route.abort())
  await page.keyboard.press('ControlOrMeta+s')
  await notice(page, /Save failed/)
  expect(downloads).toHaveLength(0)
  await page.unroute(/ClaraSansKR/)
  expect(await linesIn(await save(), 'name')).toEqual(['홍길동'])
})

test('a letter without a font in a corrected line is refused, and the line stays', async ({
  page,
}) => {
  const save = saver(page)
  await openPdf(page)
  await goTo(page, 4)
  await correct(page, page, 'Fill in the form', '양식 😀')
  const saved = await save()
  await notice(page, /page 4 could not be applied.*no available font can draw/)
  expect(await textOf(saved, 4)).toBe(await textOf(GUIDE.bytes, 4))
})

test('a part of the font tools that does not arrive stops the save', async ({ page }) => {
  const save = saver(page)
  const downloads = collectDownloads(page)
  await openPdf(page)
  await goTo(page, 4)
  await field(page, 'name').fill('홍길동')
  await page.route(/harfbuzz-subset/, (route) => route.abort())
  await page.keyboard.press('ControlOrMeta+s')
  await notice(page, /Save failed/)
  expect(downloads).toHaveLength(0)
  await page.unroute(/harfbuzz-subset/)
  expect(await linesIn(await save(), 'name')).toEqual(['홍길동'])
})

test('a font that did not arrive for a refused text stops no later save', async ({ page }) => {
  const save = saver(page)
  await openPdf(page)
  await page.route(/ClaraSansKR/, (route) => route.abort())
  await tab(page, 'Edit')
  await tool(page, 'Insert text')
  const dialog = page.locator('.pdf-static-text-dialog')
  await dialog.locator('textarea').fill('완료')
  await dialog.locator('.btn-primary').click()
  await expect(dialog).toHaveCount(0)
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Menu' }).click()
  await page.getByRole('menuitem', { name: 'File' }).click()
  await page.getByRole('menuitem', { name: /^Save As/ }).click()
  await page.locator('.co-dialog input').fill('copy')
  await save(() => page.keyboard.press('Enter'))
})

test('fields are found on a form of paper, moved, changed, removed and filled in', async ({
  page,
}) => {
  const save = saver(page)
  const problems = await openPdf(page, await paperForm())
  await tab(page, 'Form Design')
  await tool(page, 'Auto detect')
  await notice(page, /3 fields detected and added/)
  const designed = (name: string) => page.locator(`.pdf-formdesign-field[title="${name}"]`)
  const settings = page.locator('.pdf-formdesign-props')
  const done = () => settings.getByRole('button', { name: 'Done' }).click()
  const drag = async (from: Locator, x: number, y: number) => {
    const box = (await from.boundingBox())!
    const start = [box.x + box.width / 2, box.y + box.height / 2] as const
    await page.mouse.move(...start)
    await page.mouse.down()
    await page.mouse.move(start[0] + x, start[1] + y, { steps: 5 })
    await page.mouse.up()
  }

  await page.keyboard.press('Escape')
  await designed('team').click()
  await settings.getByRole('button', { name: 'Delete' }).click()
  await expect(designed('team')).toHaveCount(0)
  await designed('name').click()
  await settings.getByLabel('Default value').fill('홍길동')
  await drag(designed('city'), 0, 60)
  await drag(page.locator('.pdf-formdesign-handle.is-se'), 0, 60)
  await settings.getByLabel('Multi-line').check()

  await done()
  const first = await save()
  expect(await valuesIn(first)).toEqual({ name: '홍길동', city: undefined })
  expect(await linesIn(first, 'name')).toEqual(['홍길동'])
  const [name, city] = [await rectangleOf(first, 'name'), await rectangleOf(first, 'city')]
  expect(name.y - city.y - city.height).toBeGreaterThan(80)
  expect(city.height).toBeGreaterThan(1.5 * name.height)

  await tab(page, 'Fill Form')
  await field(page, 'city').click()
  await page.keyboard.insertText('서울특별시 중구\n세종대로 110')
  const second = await save()
  expect(await linesIn(second, 'name')).toEqual(['홍길동'])
  expect(await linesIn(second, 'city')).toEqual(['서울특별시 중구', '세종대로 110'])

  await tab(page, 'Form Design')
  await drag(designed('name'), 60, 0)
  await done()
  const third = await save()
  expect((await rectangleOf(third, 'name')).x).toBeGreaterThan(name.x + 20)
  expect(await linesIn(third, 'name')).toEqual(['홍길동'])
  expect(problems).toEqual([])
})

test('a person is told what saving a form of Adobe LiveCycle drops when it opens', async ({
  page,
}) => {
  const pdf = await PDFDocument.load(GUIDE.bytes, { updateMetadata: false })
  const form = pdf.getForm().acroForm.dict
  form.set(PDFName.of('XFA'), PDFArray.withContext(pdf.context))
  form.lookup(PDFName.of('XFA'), PDFArray).push(PDFString.of('template'))
  form
    .lookup(PDFName.of('XFA'), PDFArray)
    .push(pdf.context.register(pdf.context.stream('<template/>')))
  await openPdf(page, await pdf.save({ updateFieldAppearances: false }))
  await notice(page, /XFA.*saving may not preserve/)
})
