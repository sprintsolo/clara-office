import { expect, test, type Page } from '@playwright/test'
import type { EditorSettings } from '../../embed/embed'
import {
  asksBeforeLeaving,
  embed,
  innerFrame,
  outcome,
  press,
  received,
  tryEveryKeyAndButton,
  visit,
} from './application'
import {
  commentsIn,
  correct,
  draw,
  GUIDE,
  highlight,
  isReady,
  kindsOfChangedObjects,
  tab,
  textOf,
} from './pdf'

async function open(page: Page, baseURL: string | undefined, settings?: Partial<EditorSettings>) {
  const frame = await embed(page, baseURL!, 'pdf', GUIDE, settings)
  expect(await outcome(page)).toBe('opened')
  await isReady(frame)
  return frame
}
const set = (page: Page, settings: Partial<EditorSettings>) =>
  page.evaluate((settings) => window.editor.set(settings), settings)
const unsaved = (page: Page) => page.evaluate(() => window.unsaved)
async function save(page: Page, times = 1) {
  await press(page, 's')
  await expect.poll(async () => (await received(page)).length).toBe(times)
  return (await received(page)).at(-1)!
}

const inWorker = async (page: Page) =>
  Buffer.from(
    await innerFrame(page).evaluate(async () => {
      const { pdfApi } = window as unknown as {
        pdfApi: Record<'consumePending' | 'readFile', (path?: string) => Promise<unknown>>
      }
      const path = (await pdfApi.consumePending()) as string
      return [...new Uint8Array((await pdfApi.readFile(path)) as ArrayBuffer)]
    }),
  )
async function expectUntouched(page: Page) {
  expect(await asksBeforeLeaving(page)).toBe(false)
  expect((await inWorker(page)).equals(GUIDE.bytes)).toBe(true)
  expect(await unsaved(page)).toEqual([])
}

for (const name of ['Home', 'Annotate', 'Edit', 'Pages', 'View'])
  test(`nothing under ${name} changes a PDF that is open for viewing`, async ({
    page,
    baseURL,
  }) => {
    test.slow()
    await visit(page)
    const frame = await open(page, baseURL, { mode: 'viewing' })
    await tab(frame, name)
    await tryEveryKeyAndButton(page, frame)
    await expectUntouched(page)
  })

const CHANGES = [
  'save',
  'insertBlankPage',
  'insertPdf',
  'replacePages',
  'cropPages',
  'setPageSize',
  'mergePages',
  'splitPages',
  'restoreFile',
  'signWithCertificate',
]
test('the worker refuses changes of a PDF that is open for viewing until it may be edited', async ({
  page,
  baseURL,
}) => {
  await visit(page)
  const frame = await open(page, baseURL, { mode: 'viewing' })
  await frame.locator('.pdf-thumb-box').first().click({ button: 'right' })
  await expect(frame.locator('.thumb-menu')).toBeHidden()
  const answers = await innerFrame(page).evaluate(async (changes) => {
    const { pdfApi } = window as unknown as {
      pdfApi: Record<string, (given?: unknown) => Promise<unknown>>
    }
    const path = await pdfApi.consumePending!()
    const request = { path, pageIndex: 0, atIndex: 0, pages: [0], size: [300, 300] }
    return Promise.all(changes.map((name) => pdfApi[name]!(request)))
  }, CHANGES)
  for (const answer of answers)
    expect(answer).toEqual({ ok: false, error: expect.stringContaining('viewing only') })
  await expectUntouched(page)

  await set(page, { mode: 'editing' })
  await highlight(page, frame, 'How we run')
  await expect.poll(() => unsaved(page)).toEqual([true])
  const { bytes } = await save(page)
  await expect.poll(() => unsaved(page)).toEqual([true, false])
  expect(await commentsIn(bytes)).toHaveLength((await commentsIn(GUIDE.bytes)).length + 1)
  const changed = await kindsOfChangedObjects(GUIDE.bytes, bytes)
  expect(changed.filter((kind) => kind === 'Page')).toHaveLength(1)
})

test('what was edited before viewing stays, and can be saved but not undone', async ({
  page,
  baseURL,
}) => {
  await visit(page)
  const frame = await open(page, baseURL)
  await correct(page, frame, 'How we run', 'How we ran the bakery')
  await set(page, { mode: 'viewing' })
  await expect(frame.locator('.pdf-textedit-input')).toHaveCount(0)
  await expect(frame.getByRole('button', { name: /^Undo/ })).toBeDisabled()
  await press(page, 'z')
  const { bytes } = await save(page)
  expect(await textOf(bytes, 1)).toContain('How we ran the bakery')
  await expect.poll(() => unsaved(page)).toEqual([true, false])
})

test('a comment that is still being written is kept when viewing begins', async ({
  page,
  baseURL,
}) => {
  await visit(page)
  const frame = await open(page, baseURL)
  await draw(page, frame, 'Note', [0.35, 0.8])
  await frame.locator('.pdf-note-draft-box textarea').fill('Ask the mill')
  await set(page, { mode: 'viewing' })
  await expect(frame.locator('.pdf-note-comment-body', { hasText: 'Ask the mill' })).toBeVisible()
  const { bytes } = await save(page)
  expect(await commentsIn(bytes)).toContainEqual(
    expect.objectContaining({ contents: 'Ask the mill' }),
  )
})
