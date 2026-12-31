import { expect, test, type Page } from '@playwright/test'
import {
  accept,
  asksBeforeLeaving,
  embed,
  outcome,
  press,
  received,
  refuseWith,
  untilAskedToStoreWithoutAnswering,
  visit,
} from './application'
import type { EditorSettings } from '../../embed/embed'
import { collectDownloads } from './editor'
import {
  annotationsIn,
  changedObjects,
  commentsIn,
  correct,
  draw,
  fillForm,
  goTo,
  GUIDE,
  highlight,
  isReady,
  note,
  stamp,
  tab,
  textOf,
  valuesIn,
} from './pdf'

async function open(
  page: Page,
  baseURL: string | undefined,
  document: typeof GUIDE | 'new' = GUIDE,
  settings?: Partial<EditorSettings>,
) {
  const frame = await embed(page, baseURL!, 'pdf', document, settings)
  expect(await outcome(page)).toBe('opened')
  await isReady(frame)
  return frame
}
async function save(page: Page, times = 1) {
  await press(page, 's')
  await expect.poll(async () => (await received(page)).length).toBe(times)
  return (await received(page)).at(-1)!
}
const set = (page: Page, settings: Partial<EditorSettings>) =>
  page.evaluate((settings) => window.editor.set(settings), settings)
const rename = (page: Page, name: string) =>
  page.evaluate((name) => window.editor.rename(name), name)
const unsaved = (page: Page) => page.evaluate(() => window.unsaved)

const [WINTER, SATURDAY] = [
  { page: 2, type: 'Highlight', contents: 'Does this hold in winter?', author: 'Dana Reed' },
  { page: 3, type: 'Text', contents: 'Three people on Saturday.', author: 'Dana Reed' },
] as const
const OF_DANA = [WINTER, SATURDAY]

test('a person comments, draws, stamps and fills in the form, and the application gets the file', async ({
  page,
  baseURL,
}) => {
  const problems = await visit(page)
  const downloads = collectDownloads(page)
  const frame = await open(page, baseURL, GUIDE, { author: 'Kim Lee' })
  await highlight(page, frame, 'How we run')
  await draw(page, frame, 'Draw', [0.5, 0.6], [0.55, 0.7], [0.6, 0.6])
  await draw(page, frame, 'Rectangle', [0.65, 0.6], [0.8, 0.7])
  await stamp(page, frame, [0.5, 0.85])
  await note(page, frame, [0.35, 0.8], 'Ask the mill')
  await fillForm(page, frame, 'Dana Reed')
  await expect.poll(() => unsaved(page)).toEqual([true])

  const saved = await save(page)
  await expect.poll(() => unsaved(page)).toEqual([true, false])
  expect(saved).toMatchObject({ kind: 'document', name: 'guide.pdf' })
  const ofKim = ['Highlight', 'Ink', 'Square', 'Stamp', 'Text'].map((type) =>
    expect.objectContaining({ page: 1, type, author: 'Kim Lee' }),
  )
  const comments = await commentsIn(saved.bytes)
  expect(comments.filter(({ page }) => page === 1)).toEqual(expect.arrayContaining(ofKim))
  expect(comments).toHaveLength(ofKim.length + OF_DANA.length)
  expect(comments).toContainEqual(expect.objectContaining({ contents: 'Ask the mill' }))
  expect(await valuesIn(saved.bytes)).toEqual({
    name: 'Dana Reed',
    bread: 'Rye bread',
    sliced: true,
  })

  const [before, start] = [GUIDE.bytes, saved.bytes.subarray(0, GUIDE.bytes.length)]
  expect(start.equals(before)).toBe(true)
  const changed = await changedObjects(before, saved.bytes)
  expect(changed.filter((kind) => kind === 'Page')).toHaveLength(1)
  expect(changed.filter((kind) => !/^(Page|Widget|with .*\/FT\b.*)$/.test(kind))).toEqual([])
  expect(downloads).toEqual([])
  expect(problems).toEqual([])

  await visit(page)
  const again = await open(page, baseURL, { name: 'guide.pdf', bytes: saved.bytes })
  await expect(again.locator('.pdf-note-comment-body', { hasText: 'Ask the mill' })).toBeVisible()
  await tab(again, 'View')
  await goTo(again, 4)
  await expect(again.getByTitle('name', { exact: true })).toHaveValue('Dana Reed')
  await expect(again.locator('.pdf-form-checkbox')).toBeChecked()
})

test('comments of the file are edited, answered and deleted', async ({ page, baseURL }) => {
  await visit(page)
  const frame = await open(page, baseURL, GUIDE, { author: 'Kim Lee' })
  await goTo(frame, 2)
  const card = frame.locator('.pdf-note-card')
  await card.filter({ hasText: 'winter' }).click()
  await card.getByRole('button', { name: 'Edit', exact: true }).click()
  await card.locator('.pdf-note-edit-box textarea').fill('Does this hold in summer?')
  await card.getByRole('button', { name: 'OK' }).click()
  await card.getByPlaceholder('Reply').fill('It does.')
  await card.getByRole('button', { name: 'Reply' }).click()
  await expect(card.filter({ hasText: 'It does.' })).toBeVisible()
  const first = await commentsIn((await save(page)).bytes)
  expect(first).toEqual([
    expect.objectContaining({ ...WINTER, contents: 'Does this hold in summer?' }),
    { page: 2, type: 'Text', contents: 'It does.', author: 'Kim Lee', answers: true },
    expect.objectContaining(SATURDAY),
  ])

  await set(page, { author: 'Lee Moon' })
  await goTo(frame, 3)
  await card.filter({ hasText: 'Saturday' }).click()
  await card.getByPlaceholder('Reply').fill('And on Sunday?')
  await card.getByRole('button', { name: 'Reply' }).click()
  await goTo(frame, 2)
  await card.filter({ hasText: 'summer' }).click()
  await card.locator('.pdf-note-comment-del').first().click()
  await expect(card.filter({ hasText: 'summer' })).toHaveCount(0)
  expect(await commentsIn((await save(page, 2)).bytes)).toEqual([
    expect.objectContaining(SATURDAY),
    { page: 3, type: 'Text', contents: 'And on Sunday?', author: 'Lee Moon', answers: true },
  ])
})

test('a refused save stays unsaved, and the next one has everything', async ({ page, baseURL }) => {
  await visit(page)
  const frame = await open(page, baseURL)
  await highlight(page, frame, 'How we run')
  await refuseWith(page, 'The shelf is full')
  await press(page, 's')
  await expect(frame.getByText(/The shelf is full/).first()).toBeVisible()
  expect(await received(page)).toEqual([])
  expect(await asksBeforeLeaving(page)).toBe(true)
  expect(await unsaved(page)).toEqual([true])

  await accept(page)
  await note(page, frame, [0.5, 0.8], 'Ask the mill')
  const { bytes } = await save(page)
  await expect.poll(() => asksBeforeLeaving(page)).toBe(false)
  expect((await commentsIn(bytes)).filter(({ page }) => page === 1).map((c) => c.type)).toEqual([
    'Highlight',
    'Text',
  ])
})

test('an edit made while the application stores the file is kept and stays unsaved', async ({
  page,
  baseURL,
}) => {
  await visit(page)
  const frame = await open(page, baseURL)
  await highlight(page, frame, 'How we run')
  const asked = untilAskedToStoreWithoutAnswering(page)
  await press(page, 's')
  await asked
  await draw(page, frame, 'Rectangle', [0.6, 0.6], [0.8, 0.7])
  await page.evaluate(() => window.finishStoring())
  await expect.poll(async () => (await received(page)).length).toBe(1)
  expect(await asksBeforeLeaving(page)).toBe(true)
  expect((await unsaved(page)).at(-1)).toBe(true)

  await accept(page)
  const { bytes } = await save(page, 2)
  await expect.poll(() => asksBeforeLeaving(page)).toBe(false)
  const types = async (file: Buffer) =>
    (await commentsIn(file)).filter(({ page }) => page === 1).map(({ type }) => type)
  expect(await types((await received(page))[0]!.bytes)).toEqual(['Highlight'])
  expect(await types(bytes)).toEqual(['Highlight', 'Square'])
})

test('a comment that is still being typed counts as unsaved', async ({ page, baseURL }) => {
  await visit(page)
  const frame = await open(page, baseURL)
  await goTo(frame, 2)
  const card = frame.locator('.pdf-note-card')
  await card.filter({ hasText: 'winter' }).click()
  await card.getByPlaceholder('Reply').fill('It does.')
  await expect.poll(() => unsaved(page)).toEqual([true])
  await card.getByPlaceholder('Reply').fill('')
  await expect.poll(() => unsaved(page)).toEqual([true, false])
})

test('a new PDF takes the name of the application', async ({ page, baseURL }) => {
  await visit(page)
  const frame = await open(page, baseURL, 'new')
  expect(await rename(page, 'Orders')).toBe('Orders.pdf')
  await draw(page, frame, 'Draw', [0.3, 0.3], [0.5, 0.5])
  const first = await save(page)
  expect(first).toMatchObject({ kind: 'document', name: 'Orders.pdf' })
  expect((await commentsIn(first.bytes)).map(({ type }) => type)).toEqual(['Ink'])

  expect(await rename(page, 'Orders of May.pdf')).toBe('Orders of May.pdf')
  await draw(page, frame, 'Rectangle', [0.3, 0.3], [0.5, 0.5])
  const second = await save(page, 2)
  expect(second.name).toBe('Orders of May.pdf')
  expect((await commentsIn(second.bytes)).map(({ type }) => type)).toEqual(['Ink', 'Square'])
})

test.describe('Save As', () => {
  async function saveAs(page: Page, frame: ReturnType<Page['frameLocator']>, name: string) {
    await page.keyboard.press('ControlOrMeta+Shift+s')
    const dialog = frame.locator('.co-dialog')
    await dialog.locator('input').fill(name)
    await dialog.getByRole('button', { name: 'Save', exact: true }).click()
  }

  test('the editor goes on with the copy', async ({ page, baseURL }) => {
    await visit(page)
    const frame = await open(page, baseURL)
    await highlight(page, frame, 'How we run')
    await saveAs(page, frame, 'copy')
    await expect.poll(async () => (await received(page)).length).toBe(1)
    const [copy] = await received(page)
    expect(copy).toMatchObject({ kind: 'document', name: 'copy.pdf' })
    expect(await commentsIn(copy!.bytes)).toHaveLength(1 + OF_DANA.length)
    await expect.poll(() => unsaved(page)).toEqual([true, false])

    await draw(page, frame, 'Rectangle', [0.6, 0.6], [0.8, 0.7])
    const next = await save(page, 2)
    expect(next.name).toBe('copy.pdf')
    expect(await commentsIn(next.bytes)).toHaveLength(2 + OF_DANA.length)
  })

  test('a document without edits is copied, too', async ({ page, baseURL }) => {
    await visit(page)
    const frame = await open(page, baseURL)
    await frame.locator('.pdf-scroll').click({ position: { x: 5, y: 5 } })
    await saveAs(page, frame, 'copy')
    await expect.poll(async () => (await received(page)).length).toBe(1)
    const [copy] = await received(page)
    expect(copy).toMatchObject({ kind: 'document', name: 'copy.pdf' })
    expect(await annotationsIn(copy!.bytes)).toEqual(await annotationsIn(GUIDE.bytes))
  })

  test('when the application refuses the copy, the name and the edits stay', async ({
    page,
    baseURL,
  }) => {
    await visit(page)
    const frame = await open(page, baseURL)
    await highlight(page, frame, 'How we run')
    await refuseWith(page, 'The shelf is full')
    await saveAs(page, frame, 'copy')
    await expect(frame.getByText(/The shelf is full/).first()).toBeVisible()
    expect(await asksBeforeLeaving(page)).toBe(true)
    await accept(page)
    const saved = await save(page)
    expect(saved.name).toBe('guide.pdf')
    expect(await commentsIn(saved.bytes)).toHaveLength(1 + OF_DANA.length)
  })
})

test('language and theme are taken at the start and while the PDF is open', async ({
  page,
  baseURL,
}) => {
  await visit(page)
  const frame = await open(page, baseURL, GUIDE, { language: 'ko', theme: 'dark' })
  const theme = () => frame.locator('html').getAttribute('data-theme')
  await expect(frame.locator('.ribbon-tab').first()).toHaveText('홈')
  expect(await theme()).toBe('dark')
  await highlight(page, frame, 'How we run')
  await set(page, { language: 'en', theme: 'light' })
  await expect(frame.locator('.ribbon-tab').first()).toHaveText('Home')
  await expect.poll(theme).toBe('light')
  expect(await commentsIn((await save(page)).bytes)).toHaveLength(1 + OF_DANA.length)
})

test('a damaged file is reported, and nothing takes its place', async ({ page, baseURL }) => {
  await visit(page)
  const damaged = { name: 'guide.pdf', bytes: Buffer.from('not a pdf') }
  const frame = await embed(page, baseURL!, 'pdf', damaged)
  expect(await outcome(page)).toMatch(/^damaged: ./)
  await expect(frame.locator('.co-dialog')).toContainText(/damaged/)
  await press(page, 's')
  await page.keyboard.press('Escape')
  await expect(frame.locator('.co-dialog')).toBeVisible()
  expect(await received(page)).toEqual([])
})

test('a file of another kind is refused', async ({ page, baseURL }) => {
  await visit(page)
  await embed(page, baseURL!, 'pdf', { name: 'guide.docx', bytes: GUIDE.bytes })
  expect(await outcome(page)).toMatch(/^unsupported-type: ./)
})

test('the document stays the one the application gave, and no agent is offered', async ({
  page,
  baseURL,
}) => {
  await visit(page)
  const frame = await open(page, baseURL)
  let choosers = 0
  page.on('filechooser', () => void choosers++)
  await press(page, 'o')
  await frame.getByRole('button', { name: 'Menu', exact: true }).click()
  const menu = frame.getByRole('menu')
  const topics = await menu.last().getByRole('menuitem').allInnerTexts()
  expect(topics.map((each) => each.trim().split('\n')[0])).toEqual(['File', 'Edit', 'Help'])
  await menu.last().getByRole('menuitem', { name: 'File', exact: true }).click()
  const entries = await menu.last().getByRole('menuitem').allInnerTexts()
  expect(entries.join()).toMatch(/Save/)
  expect(entries.filter((entry) => /^(New|Open)|agent/i.test(entry))).toEqual([])
  expect(choosers).toBe(0)
  const refusal = page.evaluate(() => window.editor.runAgentCommand('read_document', {}))
  await expect(refusal).rejects.toThrow()
})

test('a save that cannot load what it needs fails, and the edit is kept', async ({
  page,
  baseURL,
}) => {
  await visit(page)
  const frame = await open(page, baseURL)
  await page.route('**/*.wasm', (route) => route.abort())
  await correct(page, frame, 'How we run', 'How we run the shop')
  await press(page, 's')
  await expect(frame.getByText(/Save failed/).first()).toBeVisible()
  expect(await received(page)).toEqual([])
  expect(await asksBeforeLeaving(page)).toBe(true)

  await page.unroute('**/*.wasm')
  const { bytes } = await save(page)
  expect(await textOf(bytes, 1)).toContain('How we run the shop')
  await expect.poll(() => asksBeforeLeaving(page)).toBe(false)
})
