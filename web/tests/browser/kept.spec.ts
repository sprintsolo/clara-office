import { readFileSync } from 'node:fs'
import { expect, test, type BrowserContext, type FrameLocator, type Page } from '@playwright/test'
import { strFromU8, unzipSync } from 'fflate'
import { EDITORS, embed, innerFrame, outcome, visit } from './application'
import { everythingHeld, NOTHING } from './browser-storage'
import {
  collectDownloads,
  open,
  pretendToBeOn,
  sample,
  sendMenuCommand,
  sendSlidesCommand,
} from './editor'
import { readMenu } from './menu'

type Place = Page | FrameLocator
const FILES = { docs: 'report.docx', sheets: 'sales.xlsx', slides: 'plan.pptx' } as const
const READY = {
  docs: '.ProseMirror.doc-page',
  sheets: 'canvas[id^=univer-sheet-main-canvas]',
  slides: '.thumb',
} as const
async function openIn(
  context: BrowserContext,
  editor: keyof typeof FILES,
  bytes = sample(FILES[editor]),
): Promise<Page> {
  const page = await context.newPage()
  await pretendToBeOn(page, 'Win32')
  await open(page, editor, FILES[editor], bytes, '', 'en')
  await expect(page.locator(READY[editor]).first()).toBeVisible({ timeout: 30_000 })
  if (editor === 'docs')
    await expect(page.locator('.status-page')).toContainText('of 4', { timeout: 30_000 })
  return page
}

const KEYBOARD = 'clara-office:keyboard'
const SETTINGS = 'clara-office:settings'
const DICTIONARY = 'clara-office:spell-dictionary'
const RULER = 'aidocs.showRuler'

async function assignKeyToBold(page: Page, place: Place = page) {
  const dialog = place.locator('.modal-customize-keyboard')
  await dialog.locator('.ck-search').fill('bold')
  await dialog.locator('[data-command=bold]').click()
  await dialog.locator('.ck-press').press('Control+Alt+j')
  await dialog.getByRole('button', { name: 'Assign' }).click()
  await dialog.getByRole('button', { name: 'OK' }).click()
}
const keysOfBold = async (page: Page, place: Place = page) => {
  await sendMenuCommand(page, 'tools-customize-keyboard')
  const dialog = place.locator('.modal-customize-keyboard')
  const keys = await dialog.locator('[data-command=bold] kbd').textContent()
  await dialog.getByRole('button', { name: 'OK' }).click()
  return keys
}
async function saveAs(place: Place, button: string, name?: string) {
  const dialog = place.locator('dialog.co-dialog')
  if (name) await dialog.locator('input[type=text]').fill(name)
  await dialog.getByRole('button', { name: button, exact: true }).click()
}
const gallery = (place: Place) => place.locator('.template-gallery [data-template]')
const namesIn = (place: Place) =>
  gallery(place).evaluateAll((tiles) => tiles.map((tile) => tile.getAttribute('data-template')))
const chooseUnit = async (page: Page, unit: string, place: Place = page) => {
  await sendMenuCommand(page, 'preferences')
  await place.getByLabel('Show measurements in units of').selectOption(unit)
  await page.keyboard.press('Escape')
}

test('Word: what a person set up is there after the tab was closed, and nothing else', async ({
  context,
}) => {
  test.slow()
  const first = await openIn(context, 'docs')
  await sendMenuCommand(first, 'tools-customize-keyboard')
  await assignKeyToBold(first)
  await sendMenuCommand(first, 'file-save-as-template')
  await saveAs(first, 'Save', 'Letter')
  await expect(first.locator('.status-msg')).toContainText('Letter.dotx')
  await sendMenuCommand(first, 'theme-save-current')
  await saveAs(first, 'Save', 'Blue')
  await expect(first.locator('.status-msg')).toContainText('Blue')
  await chooseUnit(first, 'pi')
  await sendMenuCommand(first, 'toggle-ruler')
  await first.evaluate(() => localStorage.setItem('docs.link.recentEmails', '["a@example.com"]'))
  await first.close({ runBeforeUnload: false })

  const second = await openIn(context, 'docs')
  const held = await everythingHeld(second)
  expect({ ...held, localStorage: {}, databases: {} }).toEqual(NOTHING)
  expect(JSON.parse(held.localStorage[KEYBOARD]!)).toMatchObject({ bold: expect.anything() })
  expect(JSON.parse(held.localStorage[SETTINGS]!)).toEqual({ measurementUnit: 'pi' })
  expect(Object.keys(held.localStorage)).toContain(RULER)
  expect(Object.keys(held.localStorage)).not.toContain('docs.link.recentEmails')
  expect(Object.keys(held.databases)).toEqual([
    'clara-office ▸ files ▸ Templates/Letter.dotx',
    'clara-office ▸ files ▸ Themes/Blue.thmx',
  ])

  expect(await keysOfBold(second)).toContain('Ctrl+Alt+J')
  await second.locator('.ribbon-tab[data-tab=design]').click()
  await second.locator('.ribbon').getByText('Themes', { exact: true }).click()
  await expect(second.getByTestId('theme-custom-Blue')).toBeVisible()
  await second.keyboard.press('Escape')
  await sendMenuCommand(second, 'preferences')
  await expect(second.getByLabel('Show measurements in units of')).toHaveValue('pi')
  await second.keyboard.press('Escape')
  await sendMenuCommand(second, 'file-new-from-template')
  await expect(gallery(second)).toHaveCount(1)
  await gallery(second).dblclick()
  await expect(gallery(second)).toHaveCount(0)
  await expect(second.locator(READY.docs).first()).toContainText('서부센터는')
})

test('PowerPoint: a template is in the gallery of the next tab', async ({ context }) => {
  const first = await openIn(context, 'slides')
  const downloads = collectDownloads(first)
  await sendSlidesCommand(first, 'save-as-template')
  await saveAs(first, 'Save', 'Pitch')
  await expect(first.locator('body')).toContainText('Pitch.potx')
  await expect(first.locator('body')).not.toContainText('/home/')
  expect(downloads).toEqual([])
  await first.close()
  const second = await openIn(context, 'slides')
  await sendSlidesCommand(second, 'new-from-template')
  await expect.poll(() => namesIn(second)).toEqual(['Pitch.potx'])
  await gallery(second).dblclick()
  await expect(gallery(second)).toHaveCount(0)
  await expect(second.locator('.thumb')).toHaveCount(3)
  expect({ ...(await everythingHeld(second)), localStorage: {}, databases: {} }).toEqual(NOTHING)
})

test('a document that is saved after a template is handed over', async ({ context }) => {
  for (const [editor, saveTemplate, saveDocument] of [
    ['docs', 'file-save-as-template', 'save-as'],
    ['slides', 'save-as-template', 'save-as'],
  ] as const) {
    const page = await context.newPage()
    await page.goto(`/${editor}.html?lang=en`)
    await expect(page.locator(READY[editor]).first()).toBeVisible({ timeout: 30_000 })
    const downloads = collectDownloads(page)
    const send = editor === 'docs' ? sendMenuCommand : sendSlidesCommand
    await send(page, saveTemplate)
    await saveAs(page, 'Save', 'Letter')
    await expect(page.locator('dialog.co-dialog')).toHaveCount(0)
    await expect(page.locator('body')).toContainText(/Letter\.(dotx|potx)/)
    await send(page, saveDocument)
    await saveAs(page, 'Save', 'Contract')
    await expect
      .poll(() => downloads.map(({ name }) => name))
      .toEqual([editor === 'docs' ? 'Contract.docx' : 'Contract.pptx'])
    await page.close({ runBeforeUnload: false })
  }
})

test('a template is asked about before it replaces another, and can be saved as a file', async ({
  context,
}) => {
  const page = await openIn(context, 'docs')
  const downloads = collectDownloads(page)
  const dialog = page.locator('dialog.co-dialog')
  for (const answer of ['Save as File', 'Save']) {
    await sendMenuCommand(page, 'file-save-as-template')
    await saveAs(page, answer, 'Letter')
    await expect(dialog).toHaveCount(0)
  }
  await expect.poll(() => downloads.map(({ name }) => name)).toEqual(['Letter.dotx'])
  await sendMenuCommand(page, 'file-save-as-template')
  await saveAs(page, 'Save', 'Letter')
  await expect(dialog).toContainText('Replace it?')
  await saveAs(page, 'Cancel')
  await expect(dialog.locator('input[type=text]')).toHaveValue('Letter')
  await saveAs(page, 'Save')
  await saveAs(page, 'Replace')
  await expect(dialog).toHaveCount(0)
  await sendMenuCommand(page, 'file-new-from-template')
  await expect.poll(() => namesIn(page)).toEqual(['Letter.dotx'])
})

test('Excel: an option stays, and what was searched for does not', async ({ context }) => {
  const first = await openIn(context, 'sheets')
  await first.locator(READY.sheets).click({ position: { x: 110, y: 97 } })
  await first.keyboard.press('Control+f')
  const find = first.locator('.find-replace-panel input').first()
  await find.fill('지게차')
  await find.press('Enter')
  await expect(first.locator('#fr-find-history option')).toHaveCount(1)
  await first.keyboard.press('Escape')
  await first.keyboard.press('Control+F1')
  await expect.poll(async () => (await everythingHeld(first)).localStorage).not.toEqual({})
  await first.close()

  const second = await openIn(context, 'sheets')
  const held = await everythingHeld(second)
  expect(held).toEqual({
    ...NOTHING,
    localStorage: { 'ai-sheets-ribbon-collapsed': 'collapsed' },
  })
  await second.locator(READY.sheets).click({ position: { x: 110, y: 97 } })
  await second.keyboard.press('Control+f')
  await expect(second.locator('.find-replace-panel')).toBeVisible()
  await expect(second.locator('#fr-find-history option')).toHaveCount(0)
})

test('Excel: a question that a person switched off stays off', async ({ context }) => {
  const file = '../../../apps/sheets/native/xlsx-engine/tests/fixtures/cross-sheet-references.ods'
  const workbook = readFileSync(new URL(file, import.meta.url))
  const openWorkbook = async () => {
    const page = await context.newPage()
    await open(page, 'sheets', 'old.ods', workbook, '', 'en')
    return page
  }
  const first = await openWorkbook()
  const question = first.locator('dialog.co-dialog')
  await question.locator('input[type=checkbox]').check()
  await question.locator('button.primary').click()
  await expect(first.getByText('My Sheet')).toBeVisible({ timeout: 30_000 })
  await first.close({ runBeforeUnload: false })
  const second = await openWorkbook()
  await expect(second.getByText('My Sheet')).toBeVisible({ timeout: 30_000 })
  expect(JSON.parse((await everythingHeld(second)).localStorage[SETTINGS]!)).toEqual({
    legacyImportSkipConfirm: { ods: true },
  })
})

test('editing and saving leaves nothing of a document in the browser', async ({ context }) => {
  test.slow()
  for (const editor of ['docs', 'sheets', 'slides'] as const) {
    const page = await openIn(context, editor)
    const downloads = collectDownloads(page)
    if (editor === 'slides') await sendSlidesCommand(page, 'new-slide')
    else {
      const start = page.locator(editor === 'docs' ? `${READY.docs} p` : READY.sheets).first()
      await start.click({ position: editor === 'docs' ? undefined : { x: 110, y: 97 } })
      await page.keyboard.type('intruder')
      await page.keyboard.press('Enter')
    }
    await page.keyboard.press('Control+s')
    await expect.poll(() => downloads.length).toBe(1)
    const held = await everythingHeld(page)
    expect({ ...held, localStorage: {} }).toEqual(NOTHING)
    const options = JSON.stringify(held.localStorage)
    expect(options).not.toMatch(/intruder|서부센터|지게차/)
    for (const file of Object.values(FILES)) expect(options).not.toContain(file.split('.')[0])
    await page.close({ runBeforeUnload: false })
  }
})

test('another open tab follows, and keeps its own changes', async ({ context }) => {
  const [first, second] = [await openIn(context, 'docs'), await openIn(context, 'docs')]
  await sendMenuCommand(first, 'tools-customize-keyboard')
  await assignKeyToBold(first)
  await chooseUnit(first, 'pi')
  await expect.poll(() => keysOfBold(second)).toContain('Ctrl+Alt+J')
  await sendMenuCommand(second, 'preferences')
  await expect(second.getByLabel('Show measurements in units of')).toHaveValue('pi')
  await second.keyboard.press('Escape')
  await sendMenuCommand(first, 'file-save-as-template')
  await saveAs(first, 'Save', 'Letter')
  await expect(first.locator('.status-msg')).toContainText('Letter.dotx')
  await sendMenuCommand(second, 'file-new-from-template')
  await expect.poll(() => namesIn(second)).toEqual(['Letter.dotx'])
})

test('tabs that made the same choices in another order do not answer each other for ever', async ({
  context,
}) => {
  await context.addInitScript(() => {
    const name = 'clara-office:settings'
    if (localStorage.getItem(name) === null)
      localStorage.setItem(name, '{"legacyImportSkipConfirm":{"odt":true}}')
  })
  const first = await openIn(context, 'docs')
  await chooseUnit(first, 'pt')
  const second = await openIn(context, 'docs')
  await first.evaluate(() => {
    window.changes = 0
    addEventListener('storage', () => window.changes++)
  })
  await chooseUnit(second, 'pi')
  await expect.poll(() => first.evaluate(() => window.changes)).toBeGreaterThan(0)
  await first.waitForTimeout(500)
  expect(await first.evaluate(() => window.changes)).toBeLessThan(3)
})

test('a person can clear what was kept, in all three editors at once', async ({ context }) => {
  const word = await openIn(context, 'docs')
  await sendMenuCommand(word, 'tools-customize-keyboard')
  await assignKeyToBold(word)
  await sendMenuCommand(word, 'file-save-as-template')
  await saveAs(word, 'Save', 'Letter')
  await expect(word.locator('.status-msg')).toContainText('Letter.dotx')
  await word.evaluate(() => {
    localStorage.setItem('clara-office:spell-dictionary', '["wrnog"]')
    localStorage.setItem('slides:recent-colors', '["#112233"]')
  })
  const excel = await openIn(context, 'sheets')
  const forget = async (answer: string) => {
    await excel.getByRole('button', { name: 'Menu', exact: true }).click()
    await excel.getByRole('menuitem', { name: 'Help', exact: true }).click()
    await excel.getByRole('menuitem', { name: 'Forget My Settings…', exact: true }).click()
    await saveAs(excel, answer)
  }
  await forget('Cancel')
  expect(await everythingHeld(excel)).not.toEqual(NOTHING)
  await forget('Forget')
  await expect.poll(() => everythingHeld(excel)).toEqual(NOTHING)
  expect(await keysOfBold(word)).not.toContain('Ctrl+Alt+J')
  expect(await everythingHeld(word)).toEqual(NOTHING)
})

test('a browser that keeps nothing still edits, and says that a template was not saved', async ({
  context,
}) => {
  await context.addInitScript(() => {
    const refuse = () => {
      throw new DOMException('denied', 'SecurityError')
    }
    Object.defineProperty(window, 'localStorage', { configurable: true, get: refuse })
    IDBFactory.prototype.open = refuse
  })
  const page = await openIn(context, 'docs')
  await sendMenuCommand(page, 'file-new-from-template')
  await expect(page.locator('.template-gallery-empty')).toBeVisible()
  await page.keyboard.press('Escape')
  await sendMenuCommand(page, 'file-save-as-template')
  await saveAs(page, 'Save', 'Letter')
  await expect(page.locator('.status-msg')).toContainText('denied')
})

type Kept = Record<string, string | number[]>
declare global {
  interface Window {
    kept: Kept
    refuseToKeep: boolean
    opened: unknown[]
    changes: number
  }
}
/** The page keeps what the editors hand over, as a server would. */
async function keepOnPage(page: Page, kept: Kept = {}) {
  await page.evaluate((kept) => {
    window.kept = kept
    window.refuseToKeep = false
    const embedEditor = window.embedEditor
    const items = Object.fromEntries(
      Object.entries(kept).map(([name, value]) => [
        name,
        typeof value === 'string' ? value : new Uint8Array(value),
      ]),
    )
    Object.assign(items, { 'Templates/deleted.dotx': null, 'from a newer editor': 'unknown' })
    const personal = {
      items,
      async onChange(name: string, value: string | Uint8Array | null) {
        if (window.refuseToKeep) throw new Error('The server is full.')
        if (value === null) delete window.kept[name]
        else window.kept[name] = typeof value === 'string' ? value : [...value]
      },
    }
    window.embedEditor = (container, options) => embedEditor(container, { ...options, personal })
  }, kept)
}
const keptOnPage = (page: Page) => page.evaluate(() => window.kept)
const wordDocument = { name: EDITORS.word.name, bytes: EDITORS.word.file }

test('the application receives what a person sets up, and gives it back on another computer', async ({
  page,
  browser,
  baseURL,
}) => {
  test.slow()
  await pretendToBeOn(page, 'Win32')
  await visit(page)
  await keepOnPage(page)
  const frame = await embed(page, baseURL!, 'word', wordDocument, { measurementUnit: 'cm' })
  expect(await outcome(page)).toBe('opened')
  await sendMenuCommand(page, 'tools-customize-keyboard')
  await assignKeyToBold(page, frame)
  await expect.poll(async () => Object.keys(await keptOnPage(page))).toContain(KEYBOARD)
  await sendMenuCommand(page, 'toggle-ruler')
  await sendMenuCommand(page, 'theme-save-current')
  await saveAs(frame, 'Save', 'Blue')
  await expect(frame.locator('.status-msg')).toContainText('Blue')
  await sendMenuCommand(page, 'file-save-as-template')
  await saveAs(frame, 'Save', 'Letter')
  await expect(frame.locator('.status-msg')).toContainText('Letter.dotx')
  const kept = await keptOnPage(page)
  expect(Object.keys(kept)).toEqual(
    expect.arrayContaining([KEYBOARD, RULER, 'Themes/Blue.thmx', 'Templates/Letter.dotx']),
  )
  expect(Object.keys(kept)).not.toContain(SETTINGS)
  const template = unzipSync(new Uint8Array(kept['Templates/Letter.dotx'] as number[]))
  expect(strFromU8(template['word/document.xml']!)).toContain('서부센터')
  expect(await innerFrame(page).evaluate(() => ({ ...localStorage }))).toEqual({})
  expect(await innerFrame(page).evaluate(() => indexedDB.databases())).toEqual([])

  const elsewhere = await browser.newContext()
  try {
    const other = await elsewhere.newPage()
    await pretendToBeOn(other, 'Win32')
    await visit(other)
    await keepOnPage(other, kept)
    const again = await embed(other, baseURL!, 'word', wordDocument)
    expect(await outcome(other)).toBe('opened')
    expect(await keysOfBold(other, again)).toContain('Ctrl+Alt+J')
    await again.locator('.ribbon-tab[data-tab=design]').click()
    await again.locator('.ribbon').getByText('Themes', { exact: true }).click()
    await expect(again.getByTestId('theme-custom-Blue')).toBeVisible()
    expect(await innerFrame(other).evaluate(() => ({ ...localStorage }))).toEqual({})
  } finally {
    await elsewhere.close()
  }
})

test('a template that the application does not store is not saved', async ({ page, baseURL }) => {
  await visit(page)
  await keepOnPage(page)
  const frame = await embed(page, baseURL!, 'word', wordDocument)
  expect(await outcome(page)).toBe('opened')
  await page.evaluate(() => (window.refuseToKeep = true))
  await sendMenuCommand(page, 'file-save-as-template')
  await saveAs(frame, 'Save', 'Letter')
  await expect(frame.locator('.status-msg')).toContainText('The server is full.')
  expect(Object.keys(await keptOnPage(page))).not.toContain('Templates/Letter.dotx')
})

test('without a keeper an embedded editor hands a template over as an export', async ({
  page,
  baseURL,
}) => {
  await visit(page)
  const frame = await embed(page, baseURL!, 'word', wordDocument, { author: 'Kim', theme: 'dark' })
  expect(await outcome(page)).toBe('opened')
  await sendMenuCommand(page, 'file-save-as-template')
  await expect(frame.getByRole('button', { name: 'Save as File' })).toHaveCount(0)
  await saveAs(frame, 'Save', 'Letter')
  await expect
    .poll(() => page.evaluate(() => window.received.map(({ kind, name }) => [kind, name])))
    .toEqual([['export', 'Letter.dotx']])
  const held = await innerFrame(page).evaluate(() => JSON.stringify({ ...localStorage }))
  expect(held).not.toMatch(/Kim|dark/)
})

test('editors of one application tell each other what changed', async ({ page, baseURL }) => {
  await visit(page)
  await page.evaluate(() => {
    document.querySelector('#editor')!.innerHTML =
      '<div id="one" style="height: 50%"></div><div id="two" style="height: 50%"></div>'
  })
  const words = await page.evaluate(
    async ([from, bytes, name]) => {
      const seen: string[] = []
      const personal = { items: {}, onChange: (name: string) => void seen.push(name) }
      const editors = ['#one', '#two'].map((place) =>
        window.embedEditor(document.querySelector(place)!, {
          editor: 'word',
          from,
          document: { name, bytes: new Uint8Array(bytes) },
          onSave() {},
          personal,
        }),
      )
      await Promise.all(editors.map(({ opened }) => opened))
      return seen
    },
    [baseURL!, [...wordDocument.bytes], wordDocument.name] as const,
  )
  expect(words).not.toContain(DICTIONARY)
  const [one, two] = page.frames().filter((frame) => frame.url().includes('embed='))
  await one!.evaluate((name) => localStorage.setItem(name, '["wrnog"]'), DICTIONARY)
  await expect
    .poll(() => two!.evaluate((name) => localStorage.getItem(name), DICTIONARY))
    .toBe('["wrnog"]')
})

for (const [editor, name] of [
  ['word', 'plan of 2027.docx'],
  ['powerpoint', 'pitch.pptx'],
] as const)
  test(`${editor}: Open Recent lists what the application supplies`, async ({ page, baseURL }) => {
    await visit(page)
    await page.evaluate((name) => {
      window.opened = []
      const embedEditor = window.embedEditor
      const files = [
        { name, id: 7 },
        { name: 'other', id: 8 },
      ]
      const recent = { files, onOpen: (file: unknown) => void window.opened.push(file) }
      window.embedEditor = (container, options) => {
        const embedded = embedEditor(container, { ...options, recent })
        files.unshift({ name: 'newer', id: 9 })
        return embedded
      }
    }, name)
    const { name: open, file: bytes } = EDITORS[editor]
    const frame = await embed(page, baseURL!, editor, { name: open, bytes })
    expect(await outcome(page)).toBe('opened')
    await frame.locator('[data-application-menu]').click()
    await frame.getByRole('menuitem', { name: 'File', exact: true }).click()
    await frame.getByRole('menuitem', { name: 'Open Recent', exact: true }).click()
    const entries = frame.getByRole('menu').last().getByRole('menuitem')
    await expect(entries).toHaveText([name, 'other'])
    await entries.first().click()
    await expect.poll(() => page.evaluate(() => window.opened)).toEqual([{ name, id: 7 }])
  })

for (const editor of ['docs', 'slides'] as const)
  test(`${editor}: there is no Open Recent without an application`, async ({ context }) => {
    const page = await openIn(context, editor)
    const names = (await readMenu(page)).map(({ name }) => name)
    expect(names.length).toBeGreaterThan(20)
    expect(names.filter((name) => /recent/i.test(name))).toEqual([])
    expect(names.filter((name) => name.endsWith('Forget My Settings…'))).toHaveLength(1)
  })
