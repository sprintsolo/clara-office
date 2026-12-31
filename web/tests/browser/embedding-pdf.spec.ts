import { expect, test, type FrameLocator, type Page } from '@playwright/test'
import { PDFDocument } from 'pdf-lib'
import {
  accept,
  asksBeforeLeaving,
  embed,
  leaveEditor,
  outcome,
  press,
  received,
  refuseWith,
  untilAskedToStoreWithoutAnswering,
  visit,
} from './application'
import type { EditorSettings } from '../../embed/embed'
import { certificateFile, issue, PERSON } from '../certificates'
import { collectDownloads, sample } from './editor'
import {
  annotationsIn,
  checkCertificate,
  chooseCertificate,
  kindsOfChangedObjects,
  commentsIn,
  correct,
  draw,
  fillForm,
  goTo,
  GUIDE,
  highlight,
  isReady,
  note,
  signAs,
  signing,
  stamp,
  startSigning,
  tab,
  textOf,
  tool,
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
const typesOnFirstPage = async (bytes: Uint8Array) =>
  (await commentsIn(bytes)).filter(({ page }) => page === 1).map(({ type }) => type)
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
  const changed = await kindsOfChangedObjects(before, saved.bytes)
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
  await expect.poll(() => unsaved(page)).toEqual([true])

  await accept(page)
  await note(page, frame, [0.5, 0.8], 'Ask the mill')
  const { bytes } = await save(page)
  await expect.poll(() => asksBeforeLeaving(page)).toBe(false)
  expect(await typesOnFirstPage(bytes)).toEqual(['Highlight', 'Text'])
})

test('a new name right after a save keeps every edit once', async ({ page, baseURL }) => {
  await visit(page)
  const frame = await open(page, baseURL)
  await highlight(page, frame, 'How we run')
  await page.evaluate(() => {
    window.answer = () => {
      window.answer = () => {}
      setTimeout(() => void window.editor.rename('renamed'))
    }
  })
  await save(page)
  await expect.poll(() => unsaved(page)).toEqual([true, false])
  await draw(page, frame, 'Rectangle', [0.6, 0.6], [0.8, 0.7])
  const { name, bytes } = await save(page, 2)
  expect(name).toBe('renamed.pdf')
  expect(await typesOnFirstPage(bytes)).toEqual(['Highlight', 'Square'])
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
  expect(await typesOnFirstPage((await received(page))[0]!.bytes)).toEqual(['Highlight'])
  expect(await typesOnFirstPage(bytes)).toEqual(['Highlight', 'Square'])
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

  await card.getByRole('button', { name: 'Edit', exact: true }).click()
  const box = card.locator('.pdf-note-edit-box textarea')
  await box.fill('')
  await expect.poll(() => unsaved(page)).toEqual([true, false, true])
  await box.fill(WINTER.contents)
  await expect.poll(() => unsaved(page)).toEqual([true, false, true, false])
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
  type Frame = ReturnType<Page['frameLocator']>
  async function askForName(page: Page, frame: Frame) {
    await page.keyboard.press('ControlOrMeta+Shift+s')
    const dialog = frame.locator('.co-dialog')
    await expect(dialog.locator('input')).toBeVisible()
    return dialog
  }
  async function saveAs(page: Page, frame: Frame, name: string) {
    const dialog = await askForName(page, frame)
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

  test('a copy that is asked for during a save has every edit once', async ({ page, baseURL }) => {
    await visit(page)
    const frame = await open(page, baseURL)
    await highlight(page, frame, 'How we run')
    const asked = untilAskedToStoreWithoutAnswering(page)
    await press(page, 's')
    await asked
    await draw(page, frame, 'Rectangle', [0.6, 0.6], [0.8, 0.7])
    await saveAs(page, frame, 'copy')
    await accept(page)
    await page.evaluate(() => window.finishStoring())
    await expect.poll(async () => (await received(page)).length).toBe(2)
    const [first, copy] = await received(page)
    expect([first!.name, copy!.name]).toEqual(['guide.pdf', 'copy.pdf'])
    expect(await typesOnFirstPage(copy!.bytes)).toEqual(['Highlight', 'Square'])
  })

  test('nothing is saved under the old name while a new one is asked for', async ({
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
    const dialog = await askForName(page, frame)
    await accept(page)
    await page.evaluate(() => window.finishStoring())
    await expect.poll(async () => (await received(page)).length).toBe(1)
    await leaveEditor(page)
    await dialog.locator('input').fill('copy')
    await dialog.getByRole('button', { name: 'Save', exact: true }).click()
    await expect.poll(async () => (await received(page)).at(-1)!.name).toBe('copy.pdf')
    expect((await received(page)).map(({ name }) => name)).toEqual(['guide.pdf', 'copy.pdf'])
  })

  test('the keys of the editor do nothing while a name is asked for', async ({ page, baseURL }) => {
    await visit(page)
    const frame = await open(page, baseURL)
    await highlight(page, frame, 'How we run')
    const dialog = await askForName(page, frame)
    await press(page, 's')
    await press(page, 'p')
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click()
    await expect(dialog).toHaveCount(0)
    await expect(frame.getByRole('dialog')).toHaveCount(0)
    await saveAs(page, frame, 'copy')
    await expect
      .poll(async () => (await received(page)).map(({ name }) => name))
      .toEqual(['copy.pdf'])
  })

  for (const isEdited of [true, false])
    test(`a save that waits for a refused copy ${isEdited ? 'with' : 'without'} edits goes to the document`, async ({
      page,
      baseURL,
    }) => {
      await visit(page)
      const frame = await open(page, baseURL)
      if (isEdited) await draw(page, frame, 'Draw', [0.3, 0.7], [0.5, 0.8])
      else await frame.locator('.pdf-scroll').click({ position: { x: 5, y: 5 } })
      const asked = page.evaluate(
        () =>
          new Promise<void>((asked) => {
            window.answer = () => {
              asked()
              return new Promise((_stored, refuse) => {
                window.finishStoring = () => refuse(new Error('The shelf is full'))
              })
            }
          }),
      )
      await saveAs(page, frame, 'copy')
      await asked
      await highlight(page, frame, 'How we run')
      await press(page, 's')
      await accept(page)
      await page.evaluate(() => window.finishStoring())
      await expect.poll(async () => (await received(page)).length).toBe(1)
      const [saved] = await received(page)
      expect(saved!.name).toBe('guide.pdf')
      expect((await typesOnFirstPage(saved!.bytes)).sort()).toEqual(
        isEdited ? ['Highlight', 'Ink'] : ['Highlight'],
      )
      await expect.poll(() => asksBeforeLeaving(page)).toBe(false)
    })

  test('a comment that is being changed is in the copy', async ({ page, baseURL }) => {
    await visit(page)
    const frame = await open(page, baseURL)
    await goTo(frame, 2)
    const card = frame.locator('.pdf-note-card').filter({ hasText: 'winter' })
    await card.click()
    await card.getByRole('button', { name: 'Edit', exact: true }).click()
    await frame.locator('.pdf-note-edit-box textarea').fill('Does this hold in summer?')
    await saveAs(page, frame, 'copy')
    await expect.poll(async () => (await received(page)).length).toBe(1)
    const [copy] = await received(page)
    expect((await commentsIn(copy!.bytes))[0]!.contents).toBe('Does this hold in summer?')
  })
})

test('a signed copy goes to the application, and a refused one leaves the document as it was', async ({
  page,
  baseURL,
}) => {
  await visit(page)
  const signer = issue('Alice Example', null, PERSON)
  const frame = await open(page, baseURL)
  await startSigning(frame)
  await chooseCertificate(page, frame, 'alice.p12', certificateFile(signer))
  await checkCertificate(frame)
  await expect(signing(frame).getByText('Alice Example').first()).toBeVisible()

  await refuseWith(page, 'The shelf is full')
  await signAs(frame, 'signed')
  await expect(signing(frame).getByRole('alert')).toContainText('stays as it was')
  await expect(frame.locator('.pdf-sig-banner')).toHaveCount(0)

  await accept(page)
  await signAs(frame, 'signed')
  await expect(signing(frame)).toHaveCount(0)
  await expect(frame.locator('.pdf-sig-banner')).toContainText('Signature intact')
  const signed = (await received(page)).at(-1)!
  expect(signed).toMatchObject({ kind: 'document', name: 'signed.pdf' })
  expect(Buffer.from(signed.bytes).subarray(0, GUIDE.bytes.length).equals(GUIDE.bytes)).toBe(true)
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

test('a document whose only page is missing opens, and says so in its place', async ({
  page,
  baseURL,
}) => {
  const pdf = await PDFDocument.create()
  pdf.context.delete(pdf.addPage().ref)
  await visit(page)
  const frame = await embed(page, baseURL!, 'pdf', {
    name: 'guide.pdf',
    bytes: Buffer.from(await pdf.save()),
  })
  expect(await outcome(page)).toBe('opened')
  await expect(frame.locator('.pdf-page-broken')).toBeVisible()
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

for (const [command, run] of [
  ['save', (page: Page) => press(page, 's')],
  [
    'copy',
    async (page: Page, frame: ReturnType<Page['frameLocator']>) => {
      await page.keyboard.press('ControlOrMeta+Shift+s')
      await frame.locator('.co-dialog').getByRole('button', { name: 'Save', exact: true }).click()
    },
  ],
] as const)
  test(`a ${command} that cannot load what it needs fails, and the edit is kept`, async ({
    page,
    baseURL,
  }) => {
    await visit(page)
    const frame = await open(page, baseURL)
    await page.route('**/*.wasm', (route) => route.abort())
    await correct(page, frame, 'How we run', 'How we run the shop')
    await run(page, frame)
    await expect(frame.getByText(/Save failed/).first()).toBeVisible()
    expect(await received(page)).toEqual([])
    expect(await asksBeforeLeaving(page)).toBe(true)

    await page.unroute('**/*.wasm')
    const { bytes } = await save(page)
    expect(await textOf(bytes, 1)).toContain('How we run the shop')
    await expect.poll(() => asksBeforeLeaving(page)).toBe(false)
  })

async function exportPictures(frame: FrameLocator) {
  await tab(frame, 'Home')
  await tool(frame, 'PDF Converter')
  await frame.locator('.rb-drop button', { hasText: 'Export as JPG' }).click()
}

test('the pictures of the pages reach the application together, also in the viewing mode', async ({
  page,
  baseURL,
}) => {
  await visit(page)
  const frame = await open(page, baseURL, GUIDE, { mode: 'viewing' })
  await exportPictures(frame)
  const sets = () => page.evaluate(() => window.receivedSets)
  await expect.poll(async () => (await sets()).length, { timeout: 30_000 }).toBe(1)
  const [set] = await sets()
  expect(set!.name).toBe('guide')
  expect(set!.files.map(({ name }) => name)).toEqual(
    [1, 2, 3, 4, 5].map((number) => `guide-p${number}.jpg`),
  )
  expect(await received(page)).toEqual([])
})

test('pictures that the application refuses are a failed export', async ({ page, baseURL }) => {
  await visit(page)
  const frame = await open(page, baseURL)
  await refuseWith(page, 'The shelf is full')
  await exportPictures(frame)
  await expect(frame.locator('.pdf-toast')).toContainText('The shelf is full')
  expect(await page.evaluate(() => window.receivedSets)).toEqual([])
})

test('in the viewing mode a PDF is compared with one that has a password', async ({
  page,
  baseURL,
}) => {
  await visit(page)
  const frame = await open(page, baseURL, GUIDE, { mode: 'viewing' })
  await tab(frame, 'View')
  await tool(frame, 'Compare')
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    frame.locator('.pdf-compare-pick').click(),
  ])
  const buffer = sample('form-locked.pdf')
  await chooser.setFiles({ name: 'locked.pdf', mimeType: 'application/pdf', buffer })
  await frame.locator('.pdf-pwd-dialog input').fill('open')
  await page.keyboard.press('Enter')
  await expect(frame.locator('.pdf-compare-other')).toHaveText('locked.pdf')
})
