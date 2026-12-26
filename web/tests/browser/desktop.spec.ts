import { expect, test } from '@playwright/test'
import { strFromU8, unzipSync } from 'fflate'
import { changedParts, contents, open, openNew, sample, save } from './editor'

const picture = Object.entries(unzipSync(sample('plan.pptx'))).find(([path]) =>
  path.endsWith('.png'),
)![1]

test('a copied slide is pasted and saved', async ({ page }) => {
  const problems = await open(page, 'slides', 'plan.pptx')
  const slides = page.locator('.thumb')
  await expect(slides).toHaveCount(3, { timeout: 30_000 })
  await slides.first().click()
  await page.keyboard.press('ControlOrMeta+c')
  await page.waitForFunction(() =>
    (
      window as unknown as { slidesApi: { clipboardProbe(): Promise<boolean> } }
    ).slidesApi.clipboardProbe(),
  )
  await page.keyboard.press('ControlOrMeta+v')
  await expect(slides).toHaveCount(4)

  const { changed, after } = changedParts(sample('plan.pptx'), await save(page))
  expect(changed).toContain('ppt/slides/slide4.xml')
  expect(after('ppt/presentation.xml').match(/<p:sldId /g)).toHaveLength(4)
  expect(problems).toEqual([])
})

test('an inserted picture keeps its proportions', async ({ page }) => {
  const problems = await open(page, 'slides', 'plan.pptx')
  await expect(page.locator('.thumb')).toHaveCount(3, { timeout: 30_000 })
  await page.getByRole('button', { name: '삽입', exact: true }).click()
  const chooser = page.waitForEvent('filechooser')
  await page.locator('button.rb-big', { hasText: '그림' }).click()
  await (
    await chooser
  ).setFiles({ name: 'p.png', mimeType: 'image/png', buffer: Buffer.from(picture) })
  await expect(page.getByRole('button', { name: /^저장 ?\(/ })).toBeEnabled()

  const { after, before } = changedParts(sample('plan.pptx'), await save(page))
  const frames = (xml: string) =>
    [...xml.matchAll(/<p:pic>.*?<a:ext cx="(\d+)" cy="(\d+)"/gs)].map(([, w, h]) => +w! / +h!)
  const slide = 'ppt/slides/slide1.xml'
  const added = frames(after(slide)).slice(frames(before(slide)).length)
  const size = new DataView(picture.buffer, picture.byteOffset)
  expect(added).toEqual([expect.closeTo(size.getUint32(16) / size.getUint32(20), 2)])
  expect(problems).toEqual([])
})

test('the page asks before it closes with unsaved edits, and not after a save', async ({
  page,
}) => {
  await open(page, 'sheets', 'sales.xlsx')
  await expect(page.getByText('통합 문서를 모두 로드했습니다').first()).toBeVisible({
    timeout: 30_000,
  })
  const asked: string[] = []
  page.on('dialog', async (dialog) => {
    asked.push(dialog.type())
    await dialog.dismiss()
  })
  await page.locator('canvas[id^=univer-sheet-main-canvas]').click({ position: { x: 110, y: 97 } })
  await page.keyboard.type('new')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('button', { name: /^저장 ?\(/ })).toBeEnabled()
  await page.close({ runBeforeUnload: true })
  await expect.poll(() => asked).toEqual(['beforeunload'])

  await save(page)
  await expect(page.getByRole('button', { name: /^저장 ?\(/ })).toBeDisabled()
  const closed = page.waitForEvent('close')
  await page.close({ runBeforeUnload: true })
  await closed
  expect(asked).toEqual(['beforeunload'])
})

test('neither the page nor its worker can reach another site', async ({ page }) => {
  await open(page, 'slides', 'plan.pptx')
  await expect(page.locator('.thumb')).toHaveCount(3, { timeout: 30_000 })
  const attempts: string[] = []
  await page.context().route('https://example.com/**', (route) => {
    attempts.push(route.request().url())
    return route.fulfill({ headers: { 'access-control-allow-origin': '*' } })
  })
  const leak = () =>
    fetch('https://example.com/leak').then(
      () => 'reached',
      () => 'refused',
    )
  await expect
    .poll(() => page.workers().map((worker) => worker.url()))
    .toEqual([expect.stringContaining('slides.worker')])
  expect(await page.workers()[0]!.evaluate(leak)).toBe('refused')
  expect(await page.evaluate(leak)).toBe('refused')
  expect(attempts).toEqual([])
})

test('a new workbook is saved under the name the user gives', async ({ page }) => {
  const problems = await openNew(page, 'sheets')
  const canvas = page.locator('canvas[id^=univer-sheet-main-canvas]')
  await expect(canvas).toBeVisible({ timeout: 30_000 })
  await expect(page.getByRole('button', { name: /^다른 이름으로 저장/ })).toBeEnabled()
  await canvas.click({ position: { x: 110, y: 97 } })
  await page.keyboard.type('123')
  await page.keyboard.press('Enter')

  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: /^저장 ?\(/ }).click()
  const dialog = page.locator('dialog')
  await expect(dialog.locator('input')).toHaveValue('제목 없는 스프레드시트')
  await dialog.locator('input').fill('첫 파일')
  await dialog.getByRole('button', { name: '저장' }).click()
  const file = await download
  expect(file.suggestedFilename()).toBe('첫 파일.xlsx')
  const sheet = unzipSync(await contents(file))['xl/worksheets/sheet1.xml']!
  expect(strFromU8(sheet)).toContain('<v>123</v>')
  expect(problems).toEqual([])
})

test('a new presentation reaches the user on its first save', async ({ page }) => {
  const problems = await openNew(page, 'slides')
  await expect(page.locator('.thumb')).toHaveCount(1, { timeout: 30_000 })
  await page
    .getByRole('button', { name: /새 슬라이드/ })
    .first()
    .click()
  await expect(page.locator('.thumb')).toHaveCount(2)
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: /^저장 ?\(/ }).click()
  const file = await download
  expect(file.suggestedFilename()).toMatch(/\.pptx$/)
  expect(unzipSync(await contents(file))).toHaveProperty(['ppt/slides/slide2.xml'])
  expect(problems).toEqual([])
})

for (const [name, text] of [
  ['data.csv', 'name,qty\napple,3\n'],
  ['data.tsv', 'name\tqty\napple\t3\n'],
] as const)
  test(`${name} opens`, async ({ page }) => {
    const problems = await open(page, 'sheets', name, Buffer.from(text))
    await expect(page.getByText('통합 문서를 모두 로드했습니다').first()).toBeVisible({
      timeout: 30_000,
    })
    expect(problems).toEqual([])
  })

test('a query in the address is not part of the file name', async ({ page }) => {
  await open(page, 'slides', 'plan.pptx', sample('plan.pptx'), '?token=abc')
  await expect(page.locator('.thumb')).toHaveCount(3, { timeout: 30_000 })
  await page
    .getByRole('button', { name: /새 슬라이드/ })
    .first()
    .click()
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: /^저장 ?\(/ }).click()
  expect((await download).suggestedFilename()).toBe('plan.pptx')
})
