import { expect, test, type FrameLocator, type Page } from '@playwright/test'
import { strFromU8, unzipSync } from 'fflate'
import type { EditorSettings } from '../../embed/embed'
import {
  accept,
  asksBeforeLeaving,
  EDITORS,
  embed,
  leaveEditor,
  NAMES,
  outcome,
  press,
  received,
  untilAskedToStoreWithoutAnswering,
  visit,
} from './application'
import { confirmHiding, HIDE_FROM_AI, SHOW_TO_AI } from './editor'
import { legacyDeck, ODP_WORDS, openDocumentDeck, PPT_WORDS } from './other-formats'

const set = (page: Page, settings: Partial<EditorSettings>) =>
  page.evaluate((settings) => window.editor.set(settings), settings)
const unsaved = (page: Page) => page.evaluate(() => window.unsaved)
const count = async (page: Page) => (await received(page)).length
const settle = (page: Page) => page.waitForTimeout(1_500)
const textIn = (bytes: Buffer) =>
  Object.values(unzipSync(bytes))
    .map((part) => strFromU8(part))
    .join()

const CHOICES = {
  word: 'aidocs.autoSave',
  excel: 'ai-sheets-auto-save',
  powerpoint: 'ai-slides-auto-save',
}
for (const editor of NAMES)
  test(`${editor}: the application takes AutoSave away, whoever switched it on`, async ({
    page,
    baseURL,
  }) => {
    await page.addInitScript((key) => localStorage.setItem(key, '1'), CHOICES[editor])
    await visit(page)
    const { name, file, type } = EDITORS[editor]
    const frame = await embed(
      page,
      baseURL!,
      editor,
      { name, bytes: file },
      { showAutoSave: false },
    )
    expect(await outcome(page)).toBe('opened')
    const toggle = frame.locator('.autosave-toggle')
    const edit = async (text: string) => {
      await type(page, frame, text)
      if (editor === 'powerpoint') await page.keyboard.press('Escape')
      await expect.poll(async () => (await unsaved(page)).at(-1)).toBe(true)
      await leaveEditor(page)
    }
    await expect(toggle).toBeHidden()
    await edit('first')
    await settle(page)
    expect(await count(page)).toBe(0)

    await set(page, { autoSave: true })
    await expect(toggle).toBeHidden()
    await leaveEditor(page)
    await settle(page)
    expect(await count(page)).toBe(0)

    await set(page, { showAutoSave: true })
    await expect(toggle).toBeVisible()
    await expect(toggle.locator('input')).toBeChecked()
    await leaveEditor(page)
    await expect.poll(() => count(page)).toBe(1)
    await expect.poll(async () => (await unsaved(page)).at(-1)).toBe(false)

    await set(page, { showAutoSave: false })
    await edit('second')
    await settle(page)
    expect(await count(page)).toBe(1)
    await page.locator('iframe').focus()
    await press(page, 's')
    await expect.poll(() => count(page)).toBe(2)
  })

for (const editor of NAMES)
  for (const off of [{ showAutoSave: false }, { autoSave: false }])
    test(`${editor}: no AutoSave follows a slow one after ${Object.keys(off)[0]} became false`, async ({
      page,
      baseURL,
    }) => {
      await visit(page)
      const { name, file, type } = EDITORS[editor]
      const given = { name, bytes: file }
      const frame = await embed(page, baseURL!, editor, given, { autoSave: true })
      expect(await outcome(page)).toBe('opened')
      const edit = async (text: string) => {
        await type(page, frame, text)
        if (editor === 'powerpoint') await page.keyboard.press('Escape')
      }
      await edit('Quokka')
      await expect.poll(async () => (await unsaved(page)).at(-1)).toBe(true)
      const asked = untilAskedToStoreWithoutAnswering(page)
      await leaveEditor(page)
      await asked
      await leaveEditor(page)
      await set(page, off)
      await edit('Wombat')
      await accept(page)
      await page.evaluate(() => window.finishStoring())
      await expect.poll(() => count(page)).toBe(1)
      await settle(page)
      expect(await count(page)).toBe(1)
      expect((await unsaved(page)).at(-1)).toBe(true)
      await page.locator('iframe').focus()
      await press(page, 's')
      await expect.poll(() => count(page)).toBe(2)
      expect(textIn((await received(page))[1]!.bytes)).toContain('Wombat')
    })

for (const editor of NAMES)
  test(`${editor}: an AutoSave that is switched off as it starts stores nothing`, async ({
    page,
    baseURL,
  }) => {
    await visit(page)
    const { name, file, type } = EDITORS[editor]
    const frame = await embed(page, baseURL!, editor, { name, bytes: file }, { autoSave: true })
    expect(await outcome(page)).toBe('opened')
    await type(page, frame, 'Quokka')
    if (editor === 'powerpoint') await page.keyboard.press('Escape')
    await expect.poll(async () => (await unsaved(page)).at(-1)).toBe(true)
    await page
      .frames()[1]!
      .evaluate(() =>
        new MutationObserver(() => window.dispatchEvent(new Event('blur'))).observe(
          document.documentElement,
          { attributeFilter: ['data-without-auto-save'] },
        ),
      )
    await set(page, { showAutoSave: false })
    await settle(page)
    expect(await count(page)).toBe(0)
    expect((await unsaved(page)).at(-1)).toBe(true)
  })

const MENU_OF_A_PLACE = {
  async word(_page: Page, frame: FrameLocator) {
    const paragraph = frame.locator('.doc-page p', { hasText: '서부센터는 4월에 지게차' })
    await paragraph.click({ clickCount: 3 })
    await paragraph.click({ button: 'right' })
    await expect(frame.locator('.ctx-menu')).toBeVisible()
  },
  async excel(_page: Page, frame: FrameLocator) {
    const grid = EDITORS.excel.ready(frame)
    // Univer takes any two presses at one point within half a second for a double click.
    await grid.click({ position: { x: 130, y: 97 } })
    await grid.click({ position: { x: 145, y: 97 }, button: 'right' })
    await expect(frame.getByText('노트 추가')).toBeVisible()
  },
  async powerpoint(page: Page, frame: FrameLocator) {
    const slide = frame.locator('.stage-wrap canvas').last()
    const { width, height } = (await slide.boundingBox())!
    const text = frame.locator('.slide-text-editor')
    if ((await text.count()) === 0)
      await slide.dblclick({ position: { x: width / 2, y: height * 0.38 } })
    await expect(text).toBeFocused()
    await page.keyboard.press('ControlOrMeta+a')
    await text.click({ button: 'right' })
    await expect(frame.locator('.ctx-menu')).toBeVisible()
  },
}
const MARKED = {
  word: /<go:redact w:label="비밀"/,
  excel: /비밀/,
  powerpoint: /<go:redact label="비밀"/,
}
for (const editor of NAMES)
  test(`${editor}: the application takes hiding from AI away, and marks stay in the file`, async ({
    page,
    baseURL,
  }) => {
    await visit(page)
    const { name, file } = EDITORS[editor]
    const korean = { language: 'ko', showHideFromAi: false }
    const frame = await embed(page, baseURL!, editor, { name, bytes: file }, korean)
    expect(await outcome(page)).toBe('opened')
    const entry = frame.getByText(HIDE_FROM_AI, { exact: true })
    const openMenu = () => MENU_OF_A_PLACE[editor](page, frame)
    await openMenu()
    await expect(entry).toBeHidden()
    await page.keyboard.press('Escape')

    await set(page, { showHideFromAi: true })
    await openMenu()
    await entry.click()
    const dialog = frame.getByRole('dialog', { name: HIDE_FROM_AI })
    await expect(dialog).toBeVisible()
    await set(page, { showHideFromAi: false })
    await expect(dialog).toHaveCount(0)

    await set(page, { showHideFromAi: true })
    await openMenu()
    await entry.click()
    await confirmHiding(frame as unknown as Page, '비밀')
    await openMenu()
    if (editor !== 'word') await expect(entry).toBeVisible()
    await set(page, { showHideFromAi: false })
    await expect(entry).toBeHidden()
    await page.keyboard.press('Escape')
    await openMenu()
    await expect(entry).toBeHidden()
    if (editor === 'word') await expect(frame.getByText(SHOW_TO_AI)).toBeVisible()
    await page.keyboard.press('Escape')
    await press(page, 's')
    await expect.poll(() => count(page)).toBe(1)
    expect(textIn((await received(page))[0]!.bytes)).toMatch(MARKED[editor])
  })

const slidesIn = (bytes: Buffer) =>
  Object.keys(unzipSync(bytes)).filter((name) => /^ppt\/slides\/slide\d+\.xml$/.test(name)).length
const CONVERT = 'Convert and open'
for (const [name, content, words] of [
  ['old.ppt', legacyDeck, PPT_WORDS],
  ['old.odp', () => openDocumentDeck('presentation'), ODP_WORDS],
  ['old.otp', () => openDocumentDeck('presentation-template'), ODP_WORDS],
] as const) {
  const openOld = async (page: Page, baseURL: string, settings: Partial<EditorSettings>) => {
    await visit(page)
    const given = { name, bytes: content() }
    const frame = await embed(page, baseURL, 'powerpoint', given, settings)
    if (settings.mode !== 'viewing')
      await frame.getByRole('button', { name: CONVERT, exact: true }).click()
    expect(await outcome(page)).toBe('opened')
    return frame
  }

  test(`powerpoint: ${name} opens for viewing without a question, and can be edited later`, async ({
    page,
    baseURL,
  }) => {
    const frame = await openOld(page, baseURL!, { mode: 'viewing', autoSave: true })
    await expect(frame.locator('.co-dialog')).toHaveCount(0)
    await leaveEditor(page)
    await settle(page)
    expect(await unsaved(page)).toEqual([])
    expect(await count(page)).toBe(0)

    await set(page, { mode: 'editing' })
    await addSlide(frame)
    await expect.poll(() => unsaved(page)).toEqual([true])
    await leaveEditor(page)
    await expect
      .poll(async () => (await received(page)).map(({ name }) => name))
      .toEqual(['old.pptx'])
  })

  test(`powerpoint: ${name} is unsaved from its first edit on, and a save before it hands over the .pptx`, async ({
    page,
    baseURL,
  }) => {
    const frame = await openOld(page, baseURL!, { autoSave: true })
    await settle(page)
    expect(await unsaved(page)).toEqual([])
    expect(await asksBeforeLeaving(page)).toBe(false)
    await leaveEditor(page)
    await settle(page)
    expect(await count(page)).toBe(0)

    const save = frame.getByRole('button', { name: /^Save ?\(/ })
    await expect(save).toBeEnabled()
    await save.click()
    await expect.poll(() => count(page)).toBe(1)
    const [saved] = await received(page)
    expect(saved).toMatchObject({ kind: 'document', name: 'old.pptx' })
    expect(textIn(saved!.bytes)).toContain(words)
    await expect(save).toBeDisabled()
    expect(await unsaved(page)).toEqual([])

    await addSlide(frame)
    await expect.poll(() => unsaved(page)).toEqual([true])
    expect(await asksBeforeLeaving(page)).toBe(true)
    await leaveEditor(page)
    await expect.poll(() => count(page)).toBe(2)
    await expect.poll(() => unsaved(page)).toEqual([true, false])
  })
}

const { name: PLAN, file: plan } = EDITORS.powerpoint
for (const [name, content] of [
  ['old.ppt', legacyDeck],
  ['old.odp', () => openDocumentDeck('presentation')],
  [PLAN, () => plan],
] as const) {
  const openDeck = async (page: Page, baseURL: string, autoSave: boolean) => {
    await visit(page)
    const given = { name, bytes: content() }
    const frame = await embed(page, baseURL, 'powerpoint', given, { autoSave })
    if (name !== PLAN) await frame.getByRole('button', { name: CONVERT, exact: true }).click()
    expect(await outcome(page)).toBe('opened')
    const thumbs = frame.locator('.thumb')
    await expect(thumbs.first()).toBeVisible()
    return { frame, thumbs, slides: await thumbs.count() }
  }
  const step = async (page: Page, key: string) => {
    await page.locator('iframe').focus()
    await press(page, key)
  }

  test(`powerpoint: ${name} is unsaved after an undo of what was stored, and saved again after a redo`, async ({
    page,
    baseURL,
  }) => {
    const { frame, thumbs, slides } = await openDeck(page, baseURL!, false)
    const save = frame.getByRole('button', { name: /^Save ?\(/ })
    await addSlide(frame)
    await expect.poll(() => unsaved(page)).toEqual([true])
    await step(page, 'z')
    await expect(thumbs).toHaveCount(slides)
    await expect.poll(() => unsaved(page)).toEqual([true, false])

    await addSlide(frame)
    await expect.poll(() => unsaved(page)).toEqual([true, false, true])
    await step(page, 's')
    await expect.poll(() => count(page)).toBe(1)
    await expect.poll(() => unsaved(page)).toEqual([true, false, true, false])
    await step(page, 'z')
    await expect(thumbs).toHaveCount(slides)
    await expect.poll(async () => (await unsaved(page)).at(-1)).toBe(true)
    await expect(save).toBeEnabled()
    expect(await asksBeforeLeaving(page)).toBe(true)
    await step(page, 'y')
    await expect(thumbs).toHaveCount(slides + 1)
    await expect.poll(async () => (await unsaved(page)).at(-1)).toBe(false)
    await expect(save).toBeDisabled()

    await step(page, 'z')
    await expect(thumbs).toHaveCount(slides)
    await set(page, { autoSave: true })
    await leaveEditor(page)
    await expect.poll(() => count(page)).toBe(2)
    expect(slidesIn((await received(page))[1]!.bytes)).toBe(slides)
    await expect.poll(async () => (await unsaved(page)).at(-1)).toBe(false)
  })

  test(`powerpoint: ${name} is unsaved after an undo while the application stores it`, async ({
    page,
    baseURL,
  }) => {
    const { frame, thumbs, slides } = await openDeck(page, baseURL!, true)
    await addSlide(frame)
    await expect.poll(() => unsaved(page)).toEqual([true])
    const asked = untilAskedToStoreWithoutAnswering(page)
    await leaveEditor(page)
    await asked
    await step(page, 'z')
    await expect(thumbs).toHaveCount(slides)
    await accept(page)
    await page.evaluate(() => window.finishStoring())
    await expect.poll(() => count(page)).toBe(1)
    await settle(page)
    expect((await unsaved(page)).at(-1)).toBe(true)
    await leaveEditor(page)
    await expect.poll(() => count(page)).toBe(2)
    const stored = (await received(page)).map(({ bytes }) => slidesIn(bytes))
    expect(stored).toEqual([slides + 1, slides])
  })
}
async function addSlide(frame: FrameLocator) {
  const thumbs = frame.locator('.thumb')
  const before = await thumbs.count()
  await frame
    .getByRole('button', { name: /New Slide/ })
    .first()
    .click()
  await expect(thumbs).toHaveCount(before + 1)
}
