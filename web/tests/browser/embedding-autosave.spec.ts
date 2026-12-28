import { expect, test, type Page } from '@playwright/test'
import { strFromU8, unzipSync } from 'fflate'
import {
  accept,
  drawTextBox,
  EDITORS,
  embed,
  innerFrame,
  NAMES,
  outcome,
  press,
  received,
  refuseWith,
  untilAskedToStoreWithoutAnswering,
  visit,
} from './application'
import { changedParts, collectDownloads, open } from './editor'

const AUTO_SAVE = { autoSave: true }
const TOGGLE = '.autosave-toggle'
const textIn = (bytes: Buffer) =>
  Object.values(unzipSync(bytes))
    .map((part) => strFromU8(part))
    .join()
/** GenOffice also saves at once when its window loses the focus. */
async function leaveEditor(page: Page) {
  await page.evaluate(() => {
    document.querySelector('iframe')!.focus()
    const button = document.createElement('button')
    document.body.append(button)
    button.focus()
    button.remove()
  })
}
const settle = (page: Page) => page.waitForTimeout(1_500)
const count = async (page: Page) => (await received(page)).length
const unsaved = (page: Page) => page.evaluate(() => window.unsaved.at(-1))

for (const editor of NAMES) {
  const { name, file, type, changed } = EDITORS[editor]
  const openWithAutoSave = async (page: Page, baseURL: string) => {
    const problems = await visit(page)
    const frame = await embed(page, baseURL, editor, { name, bytes: file }, AUTO_SAVE)
    expect(await outcome(page)).toBe('opened')
    await expect(frame.locator(`${TOGGLE} input`)).toBeChecked()
    return { frame, problems }
  }
  const finishTyping = async (page: Page) => {
    if (editor === 'powerpoint') await page.keyboard.press('Escape')
  }

  test(`${editor}: AutoSave stores an edit once, and the next edit again`, async ({
    page,
    baseURL,
  }) => {
    const { frame, problems } = await openWithAutoSave(page, baseURL!)
    const downloads = collectDownloads(page)
    for (const [index, word] of ['first', 'second'].entries()) {
      await type(page, frame, word)
      await finishTyping(page)
      await expect.poll(() => unsaved(page)).toBe(true)
      await leaveEditor(page)
      await expect.poll(() => count(page)).toBe(index + 1)
      const saved = (await received(page)).at(-1)!
      expect(saved).toMatchObject({ kind: 'document', name })
      const changes = changedParts(file, saved.bytes).changed
      expect(changes.filter((part) => !changed.test(part))).toEqual([])
      expect(textIn(saved.bytes)).toContain(word)
      await expect.poll(() => unsaved(page)).toBe(false)
      await leaveEditor(page)
      await settle(page)
      expect(await count(page)).toBe(index + 1)
    }
    await expect(frame.getByText('Invalid workbook')).toBeHidden()
    expect(downloads).toEqual([])
    expect(problems).toEqual([])
  })

  test(`${editor}: while the application stores a file no other save begins, and the newest text comes last`, async ({
    page,
    baseURL,
  }) => {
    const { frame } = await openWithAutoSave(page, baseURL!)
    await type(page, frame, 'Quokka')
    await finishTyping(page)
    await expect.poll(() => unsaved(page)).toBe(true)
    const asked = untilAskedToStoreWithoutAnswering(page)
    await leaveEditor(page)
    await asked
    if (editor === 'word') {
      await frame.locator('.ProseMirror.doc-page p').last().click()
      await page.keyboard.type('Wombat')
    } else await type(page, frame, 'Wombat')
    await finishTyping(page)
    await press(page, 's')
    await leaveEditor(page)
    await settle(page)
    expect(await count(page)).toBe(0)
    expect(await page.evaluate(() => window.mostAtOnce)).toBe(1)
    await accept(page)
    await page.evaluate(() => window.finishStoring())
    await expect
      .poll(async () => {
        await leaveEditor(page)
        return textIn((await received(page)).at(-1)!.bytes)
      })
      .toMatch(/Wombat/)
    await expect.poll(() => unsaved(page)).toBe(false)
    const files = (await received(page)).map(({ bytes }) => textIn(bytes))
    expect(files[0]).toContain('Quokka')
    expect(files[0]).not.toContain('Wombat')
    expect(await page.evaluate(() => window.mostAtOnce)).toBe(1)
  })

  test(`${editor}: a refused AutoSave says so, stays unsaved, and is tried again`, async ({
    page,
    baseURL,
  }) => {
    const { frame } = await openWithAutoSave(page, baseURL!)
    await type(page, frame, 'refused')
    await finishTyping(page)
    await refuseWith(page, 'The shelf is full')
    await expect(async () => {
      await leaveEditor(page)
      await expect(frame.getByText(/The shelf is full/).first()).toBeVisible({ timeout: 1_000 })
    }).toPass()
    await settle(page)
    expect(await unsaved(page)).toBe(true)
    await accept(page)
    await leaveEditor(page)
    await expect.poll(() => count(page)).toBe(1)
    expect(textIn((await received(page))[0]!.bytes)).toContain('refused')
    await expect.poll(() => unsaved(page)).toBe(false)
  })

  test(`${editor}: the application switches AutoSave, also after the person did`, async ({
    page,
    baseURL,
  }) => {
    const { frame } = await openWithAutoSave(page, baseURL!)
    const box = frame.locator(`${TOGGLE} input`)
    const set = (autoSave: boolean) =>
      page.evaluate((autoSave) => window.editor.set({ autoSave }), autoSave)
    await set(false)
    await expect(box).not.toBeChecked()
    await type(page, frame, 'typed')
    await finishTyping(page)
    await leaveEditor(page)
    await settle(page)
    expect(await count(page)).toBe(0)
    await frame.locator(TOGGLE).click()
    await expect(box).toBeChecked()
    await frame.locator(TOGGLE).click()
    await expect(box).not.toBeChecked()
    await set(true)
    await expect(box).toBeChecked()
    await leaveEditor(page)
    await expect.poll(() => count(page)).toBe(1)
  })
}

for (const editor of ['word', 'excel'] as const)
  test(`${editor}: AutoSave stores a new document although nobody leaves the editor`, async ({
    page,
    baseURL,
  }) => {
    test.setTimeout(100_000)
    await visit(page)
    const frame = await embed(page, baseURL!, editor, 'new', AUTO_SAVE)
    expect(await outcome(page)).toBe('opened')
    await EDITORS[editor].type(page, frame, 'begun')
    await expect.poll(() => count(page), { timeout: 45_000 }).toBe(1)
    const [saved] = await received(page)
    expect(saved).toMatchObject({
      kind: 'document',
      name: expect.stringMatching(/.\.(docx|xlsx)$/),
    })
    expect(textIn(saved!.bytes)).toContain('begun')
    await expect.poll(() => unsaved(page)).toBe(false)
    await expect(frame.locator('.co-dialog')).toBeHidden()

    await EDITORS[editor].type(page, frame, 'continued')
    await leaveEditor(page)
    await expect.poll(() => count(page)).toBe(2)
    const next = (await received(page))[1]!
    expect(next.name).toBe(saved!.name)
    expect(textIn(next.bytes)).toContain('continued')
  })

test('powerpoint: AutoSave stores a new presentation once it has a name', async ({
  page,
  baseURL,
}) => {
  await visit(page)
  const frame = await embed(page, baseURL!, 'powerpoint', 'new', AUTO_SAVE)
  expect(await outcome(page)).toBe('opened')
  await drawTextBox(page, frame)
  await page.keyboard.type('Quokka')
  await page.keyboard.press('Escape')
  await expect.poll(() => unsaved(page)).toBe(true)
  await leaveEditor(page)
  await settle(page)
  expect(await count(page)).toBe(0)
  await page.evaluate(() => window.editor.rename('Plan'))
  await expect
    .poll(async () => {
      await leaveEditor(page)
      return (await received(page)).map(({ name }) => name)
    })
    .toEqual(['Plan.pptx'])
  expect(textIn((await received(page))[0]!.bytes)).toContain('Quokka')
})

test('powerpoint: an AutoSave that comes during another save does not end the typing later', async ({
  page,
  baseURL,
}) => {
  await visit(page)
  const { name, file, type } = EDITORS.powerpoint
  const frame = await embed(page, baseURL!, 'powerpoint', { name, bytes: file }, AUTO_SAVE)
  expect(await outcome(page)).toBe('opened')
  await type(page, frame, 'Quokka')
  await page.keyboard.press('Escape')
  await expect.poll(() => unsaved(page)).toBe(true)
  const asked = untilAskedToStoreWithoutAnswering(page)
  await press(page, 's')
  await asked
  await leaveEditor(page)
  await type(page, frame, 'Wom')
  await accept(page)
  await page.evaluate(() => window.finishStoring())
  await expect.poll(() => count(page)).toBe(1)
  await settle(page)
  await expect(frame.locator('.slide-text-editor')).toBeVisible()
  await page.keyboard.type('bat')
  await expect(frame.locator('.slide-text-editor')).toContainText('QuokkaWombat')
})

test('excel: a save that the editor refuses is not taken for the AutoSave before it', async ({
  page,
  baseURL,
}) => {
  await visit(page)
  const { name, file, type } = EDITORS.excel
  const frame = await embed(page, baseURL!, 'excel', { name, bytes: file }, AUTO_SAVE)
  expect(await outcome(page)).toBe('opened')
  await type(page, frame, 'Quokka')
  await expect.poll(() => unsaved(page)).toBe(true)
  await leaveEditor(page)
  await expect.poll(() => count(page)).toBe(1)
  await expect.poll(() => unsaved(page)).toBe(false)
  const refused = innerFrame(page).evaluate(() => window.desktopApi.saveWorkbookEdits({}))
  await expect(refused).rejects.toThrow('Invalid')
})

test('powerpoint: leaving the editor while the application stores the deck stores it once', async ({
  page,
  baseURL,
}) => {
  await visit(page)
  const { name, file, type } = EDITORS.powerpoint
  const frame = await embed(page, baseURL!, 'powerpoint', { name, bytes: file }, AUTO_SAVE)
  expect(await outcome(page)).toBe('opened')
  await type(page, frame, 'Quokka')
  await page.keyboard.press('Escape')
  await expect.poll(() => unsaved(page)).toBe(true)
  const asked = untilAskedToStoreWithoutAnswering(page)
  await press(page, 's')
  await asked
  await leaveEditor(page)
  await accept(page)
  await page.evaluate(() => window.finishStoring())
  await expect.poll(() => unsaved(page)).toBe(false)
  await type(page, frame, 'Wombat')
  await page.keyboard.press('Escape')
  await expect.poll(() => unsaved(page)).toBe(true)
  await leaveEditor(page)
  await expect.poll(async () => textIn((await received(page)).at(-1)!.bytes)).toMatch(/Wombat/)
  expect(await count(page)).toBe(2)
})

for (const document of ['given', 'new'] as const)
  test(`excel: what is typed while AutoSave writes a ${document} workbook is kept`, async ({
    page,
    baseURL,
  }) => {
    await visit(page)
    const { name, file, type } = EDITORS.excel
    const given = document === 'new' ? document : { name, bytes: file }
    const frame = await embed(page, baseURL!, 'excel', given, AUTO_SAVE)
    expect(await outcome(page)).toBe('opened')
    await type(page, frame, 'Quokka')
    const asked = untilAskedToStoreWithoutAnswering(page)
    await innerFrame(page).evaluate(() => void window.dispatchEvent(new Event('blur')))
    await asked
    await page.keyboard.type('Wombat', { delay: 70 })
    await page.keyboard.press('Enter')
    await accept(page)
    await page.evaluate(() => window.finishStoring())
    await expect.poll(() => count(page)).toBe(1)
    await leaveEditor(page)
    await expect.poll(() => count(page)).toBe(2)
    const texts = (await received(page)).map(({ bytes }) => textIn(bytes))
    expect(texts[0]).toContain('Quokka')
    expect(texts[0]).not.toContain('Wombat')
    expect(texts[1]).toContain('Quokka')
    expect(texts[1]).toContain('Wombat')
  })

test('excel: a new workbook still gets a name when the application refused the AutoSave', async ({
  page,
  baseURL,
}) => {
  await visit(page)
  const frame = await embed(page, baseURL!, 'excel', 'new', AUTO_SAVE)
  expect(await outcome(page)).toBe('opened')
  await EDITORS.excel.type(page, frame, 'Quokka')
  await refuseWith(page, 'The shelf is full')
  await leaveEditor(page)
  await expect(frame.getByText(/The shelf is full/).first()).toBeVisible()
  await accept(page)
  await page.locator('iframe').focus()
  await press(page, 's')
  await frame.locator('.co-dialog input').fill('Plan')
  await frame.locator('.co-dialog button.primary').click()
  await expect.poll(() => count(page)).toBe(1)
  const [saved] = await received(page)
  expect(saved!.name).toBe('Plan.xlsx')
  expect(textIn(saved!.bytes)).toContain('Quokka')
})

test('excel: a new workbook that AutoSave stored keeps its name when the person saves it', async ({
  page,
  baseURL,
}) => {
  await visit(page)
  const frame = await embed(page, baseURL!, 'excel', 'new', AUTO_SAVE)
  expect(await outcome(page)).toBe('opened')
  await EDITORS.excel.type(page, frame, 'Quokka')
  await leaveEditor(page)
  await expect.poll(() => count(page)).toBe(1)
  await EDITORS.excel.type(page, frame, 'Wombat')
  await press(page, 's')
  await expect.poll(() => count(page)).toBe(2)
  await expect(frame.locator('.co-dialog')).toBeHidden()
  const [first, second] = await received(page)
  expect(second!.name).toBe(first!.name)
  expect(textIn(second!.bytes)).toContain('Wombat')
})

const ASKS_BEFORE_LEAVING = () => !dispatchEvent(new Event('beforeunload', { cancelable: true }))
const ALONE = { word: 'docs', excel: 'sheets', powerpoint: 'slides' }
const KEYS = {
  word: 'aidocs.autoSave',
  excel: 'ai-sheets-auto-save',
  powerpoint: 'ai-slides-auto-save',
}
for (const editor of NAMES)
  test(`${editor}: the stand-alone page offers no AutoSave, and saves nothing by itself`, async ({
    page,
  }) => {
    await page.addInitScript((key) => localStorage.setItem(key, '1'), KEYS[editor])
    const downloads = collectDownloads(page)
    const { name, ready, type } = EDITORS[editor]
    await open(page, ALONE[editor], name, undefined, '', 'en')
    await expect(ready(page as never)).toBeVisible({ timeout: 30_000 })
    await expect(page.locator(TOGGLE)).toBeHidden()
    await type(page, page as never, 'typed')
    if (editor === 'powerpoint') await page.keyboard.press('Escape')
    await expect.poll(() => page.evaluate(ASKS_BEFORE_LEAVING)).toBe(true)
    await page.evaluate(() => void window.dispatchEvent(new Event('blur')))
    await settle(page)
    expect(downloads).toHaveLength(0)
    await press(page, 's')
    await expect.poll(() => downloads.length).toBe(1)
    expect((await downloads[0]!.bytes).length).toBeGreaterThan(0)
  })
