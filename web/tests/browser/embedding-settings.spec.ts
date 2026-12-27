import { expect, test, type FrameLocator, type Page } from '@playwright/test'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import type { EditorSettings } from '../../embed/embed'
import {
  accept,
  asksBeforeLeaving,
  drawTextBox,
  EDITORS,
  embed,
  innerFrame,
  NAMES,
  outcome,
  press,
  received,
  refuseWith,
  SHEET,
  untilAskedToStoreWithoutAnswering,
  visit,
} from './application'
import { changedParts, runAgentCommand, sample, sendSlidesCommand } from './editor'

const set = (page: Page, settings: Partial<EditorSettings>) =>
  page.evaluate((settings) => window.editor.set(settings), settings)
const rename = (page: Page, name: string) =>
  page.evaluate((name) => window.editor.rename(name), name)
const unsaved = (page: Page) => page.evaluate(() => window.unsaved)
const textOf = (bytes: Uint8Array) =>
  Object.values(unzipSync(bytes))
    .map((part) => strFromU8(part))
    .join('\n')
async function save(page: Page, times = 1) {
  await press(page, 's')
  await expect.poll(async () => (await received(page)).length).toBe(times)
  return (await received(page)).at(-1)!
}

async function tryEveryKeyAndButton(page: Page, frame: FrameLocator) {
  const inner = innerFrame(page)
  await inner.evaluate(() => {
    window.print = () => {}
    Element.prototype.requestFullscreen = async () => {}
  })
  const middle = async () => {
    const { x, y, width, height } = (await page.locator('iframe').boundingBox())!
    return [x + width / 2, y + height / 2] as const
  }
  const keys = [
    'x',
    'Delete',
    'Backspace',
    'Enter',
    'Escape',
    'F2',
    ...[
      'b',
      'i',
      'u',
      'z',
      'y',
      'x',
      'v',
      'd',
      'e',
      'k',
      ';',
      '1',
      'Shift+z',
      'Shift+e',
      'Alt+v',
    ].map((key) => `ControlOrMeta+${key}`),
    'Shift+F11',
    'Escape',
  ]
  const [x, y] = await middle()
  await page.mouse.click(x, y)
  for (const key of keys) await page.keyboard.press(key)
  await page.mouse.dblclick(x, y)
  await page.keyboard.type('intruder')
  await page.keyboard.press('Escape')
  await inner.evaluate(() => {
    const clipboardData = new DataTransfer()
    clipboardData.setData('text/plain', 'intruder')
    clipboardData.setData('text/html', '<p>intruder</p>')
    const event = { bubbles: true, cancelable: true }
    document.activeElement!.dispatchEvent(new ClipboardEvent('paste', { ...event, clipboardData }))
    document.activeElement!.dispatchEvent(
      new DragEvent('drop', { ...event, dataTransfer: clipboardData }),
    )
  })
  const buttons = frame.locator(
    'button:visible:enabled, [role=button]:visible, [role=radio]:visible',
  )
  const names = await buttons.evaluateAll((all) =>
    all.map((each) => each.getAttribute('aria-label') ?? each.textContent ?? ''),
  )
  let pressed = 0
  for (let index = 0; index < names.length; index++) {
    const button = buttons.nth(index)
    if (/^(Save|Save As|Menu)/.test(names[index]!) || !(await button.isVisible())) continue
    const isCovered = await button.click({ timeout: 1_000 }).then(
      () => false,
      () => true,
    )
    if (!isCovered) pressed++
    await page.keyboard.type('intruder')
    await page.keyboard.press('Enter')
    await page.keyboard.press('Escape')
  }
  expect(pressed).toBeGreaterThan(3)
}

for (const editor of NAMES) {
  const { name, file, part, changed, ready, type } = EDITORS[editor]

  test(`${editor}: the application hears of edits and of their end`, async ({ page, baseURL }) => {
    await visit(page)
    const frame = await embed(page, baseURL!, editor, { name, bytes: file })
    expect(await outcome(page)).toBe('opened')
    await type(page, frame, 'typed ')
    await expect.poll(() => unsaved(page)).toEqual([true])
    await save(page)
    await expect.poll(() => unsaved(page)).toEqual([true, false])
  })

  test(`${editor}: while viewing nothing changes the document, until the application allows it`, async ({
    page,
    baseURL,
  }) => {
    test.slow()
    await visit(page)
    const frame = await embed(page, baseURL!, editor, { name, bytes: file }, { mode: 'viewing' })
    expect(await outcome(page)).toBe('opened')
    await expect(ready(frame)).toBeVisible()
    await expect(frame.locator('[data-application-menu]')).toBeVisible()
    await tryEveryKeyAndButton(page, frame)
    expect(await asksBeforeLeaving(page)).toBe(false)
    await set(page, { mode: 'editing' })
    await type(page, frame, 'allowed ')
    await expect.poll(() => unsaved(page)).toEqual([true])
    const { bytes } = await save(page)
    await expect.poll(() => unsaved(page)).toEqual([true, false])
    const parts = changedParts(file, bytes)
    expect(parts.after(part)).toContain('allowed')
    expect(textOf(bytes)).not.toContain('intruder')
    expect(parts.changed.filter((each) => !changed.test(each))).toEqual([])
  })

  test(`${editor}: edits made before viewing stay, and can be saved but not undone`, async ({
    page,
    baseURL,
  }) => {
    test.slow()
    await visit(page)
    await accept(page)
    const frame = await embed(page, baseURL!, editor, { name, bytes: file })
    expect(await outcome(page)).toBe('opened')
    await type(page, frame, 'before ')
    await set(page, { mode: 'viewing' })
    await tryEveryKeyAndButton(page, frame)
    await expect.poll(() => unsaved(page)).toEqual([true])
    const { bytes } = await save(page)
    expect(changedParts(file, bytes).after(part)).toContain('before')
    expect(textOf(bytes)).not.toContain('intruder')
    await expect.poll(() => unsaved(page)).toEqual([true, false])
  })

  test(`${editor}: language and theme apply at the start and later`, async ({ page, baseURL }) => {
    await visit(page)
    const frame = await embed(
      page,
      baseURL!,
      editor,
      { name, bytes: file },
      { language: 'de', theme: 'dark' },
    )
    expect(await outcome(page)).toBe('opened')
    const root = frame.locator('html')
    await expect(root).toHaveAttribute('lang', 'de-DE')
    await expect(root).toHaveAttribute('data-theme', 'dark')
    await expect(frame.getByRole('button', { name: 'Einfügen', exact: true }).first()).toBeVisible()
    const color = () =>
      root.evaluate((each) => {
        const { x, y } = each.querySelector('[data-application-menu]')!.getBoundingClientRect()
        return document
          .elementsFromPoint(x, y)
          .map((element) => getComputedStyle(element).backgroundColor)
          .find((color) => color !== 'rgba(0, 0, 0, 0)')
      })
    const dark = await color()

    await set(page, { language: 'ja', theme: 'light' })
    await expect(root).toHaveAttribute('lang', 'ja-JP')
    await expect(root).toHaveAttribute('data-theme', 'light')
    await expect(frame.getByRole('button', { name: '挿入', exact: true }).first()).toBeVisible()
    expect(await color()).not.toBe(dark)
    await frame.locator('[data-application-menu]').click()
    await expect(
      frame.getByRole('menuitem', { name: 'ファイル', exact: true }).first(),
    ).toBeVisible()
  })

  test(`${editor}: another name is the title and the name of the next save`, async ({
    page,
    baseURL,
  }) => {
    await visit(page)
    const frame = await embed(page, baseURL!, editor, { name, bytes: file })
    expect(await outcome(page)).toBe('opened')
    const extension = name.split('.')[1]!
    expect(await rename(page, 'Plan v2.1')).toBe(`Plan v2.1.${extension}`)
    await expect.poll(() => innerFrame(page).evaluate(() => document.title)).toContain('Plan v2.1')
    await type(page, frame, 'typed ')
    expect((await save(page)).name).toBe(`Plan v2.1.${extension}`)
    expect(await rename(page, `last.${extension}`)).toBe(`last.${extension}`)
    await type(page, frame, 'again ')
    expect((await save(page, 2)).name).toBe(`last.${extension}`)
  })

  test(`${editor}: what the editor does not know is refused`, async ({ page, baseURL }) => {
    await visit(page)
    await embed(page, baseURL!, editor, 'new', { mode: 'reading' } as never)
    expect(await outcome(page)).toMatch(/^failed: .*"reading".*"mode"/)
  })
}

const LENGTHS = {
  word: async (frame: FrameLocator) => {
    await frame.getByRole('button', { name: 'Layout', exact: true }).click()
    return () => frame.locator('.layout-num input').first().inputValue()
  },
  excel: async (frame: FrameLocator) => {
    await frame.getByRole('radio', { name: /^See the sheet page by page/ }).click()
    const ruler = frame.frameLocator('iframe').locator('.pl-ruler-h').first()
    return async () => (await ruler.locator('.pl-num').allTextContents()).join(' ')
  },
  powerpoint: async (frame: FrameLocator) => {
    await frame.getByRole('button', { name: 'View', exact: true }).click()
    await frame.getByRole('button', { name: 'Ruler', exact: true }).click()
    return async () => (await frame.locator('.ruler-h .ruler-num').allTextContents()).join(' ')
  },
}
for (const editor of NAMES)
  test(`${editor}: lengths are in the unit that the application chose`, async ({
    page,
    baseURL,
  }) => {
    await visit(page)
    const { name, file } = EDITORS[editor]
    const start = { measurementUnit: 'pt' } as const
    const frame = await embed(page, baseURL!, editor, { name, bytes: file }, start)
    expect(await outcome(page)).toBe('opened')
    const length = await LENGTHS[editor](frame)
    await expect.poll(length).toMatch(/pt|\b\d{3}\b/)
    await set(page, { measurementUnit: 'in' })
    await expect.poll(length).not.toMatch(/pt|\b\d{3}\b/)
  })

for (const editor of NAMES)
  test(`${editor}: another name waits for a save, and the save after it uses the name`, async ({
    page,
    baseURL,
  }) => {
    await visit(page)
    const { name, file, type } = EDITORS[editor]
    const frame = await embed(page, baseURL!, editor, { name, bytes: file })
    expect(await outcome(page)).toBe('opened')
    await type(page, frame, 'first ')
    const asked = untilAskedToStoreWithoutAnswering(page)
    await press(page, 's')
    await asked
    await expect(rename(page, 'Plan')).rejects.toThrow('being stored')
    await accept(page)
    await page.evaluate(() => window.finishStoring())
    const extension = name.split('.')[1]!
    expect(await rename(page, 'Plan')).toBe(`Plan.${extension}`)
    await type(page, frame, 'second ')
    await save(page, 2)
    expect((await received(page)).map(({ name }) => name)).toEqual([name, `Plan.${extension}`])
  })

for (const editor of NAMES)
  test(`${editor}: a file that the application refused is offered under the new name`, async ({
    page,
    baseURL,
  }) => {
    await visit(page)
    const { name, file, type } = EDITORS[editor]
    const frame = await embed(page, baseURL!, editor, { name, bytes: file })
    expect(await outcome(page)).toBe('opened')
    await type(page, frame, 'typed ')
    await refuseWith(page, 'That name is taken.')
    await press(page, 's')
    await expect(frame.getByText(/That name is taken/).first()).toBeVisible()
    const given = await rename(page, 'Plan')
    await accept(page)
    expect((await save(page)).name).toBe(given)
  })

test('excel: what was typed during a save stays when viewing begins', async ({ page, baseURL }) => {
  await visit(page)
  const { name, file, type } = EDITORS.excel
  const frame = await embed(page, baseURL!, 'excel', { name, bytes: file })
  expect(await outcome(page)).toBe('opened')
  await type(page, frame, 'first')
  await innerFrame(page).evaluate(() => {
    const inside = window as unknown as {
      desktopApi: { saveWorkbookEdits(...args: unknown[]): Promise<unknown> }
      isSaving: boolean
      finishSave(): void
    }
    const { saveWorkbookEdits } = inside.desktopApi
    const finished = new Promise<void>((resolve) => (inside.finishSave = resolve))
    inside.desktopApi.saveWorkbookEdits = async (...args) => {
      const saved = await saveWorkbookEdits(...args)
      inside.isSaving = true
      await finished
      return saved
    }
  })
  await press(page, 's')
  await expect
    .poll(() => innerFrame(page).evaluate(() => (window as never as { isSaving?: true }).isSaving))
    .toBe(true)
  await type(page, frame, 'second')
  await set(page, { mode: 'viewing' })
  await innerFrame(page).evaluate(() => (window as unknown as { finishSave(): void }).finishSave())
  await expect.poll(async () => (await received(page)).length).toBe(1)
  expect(textOf((await save(page, 2)).bytes)).toContain('second')
})

test('word: a password for a new document stays when it gets a name', async ({ page, baseURL }) => {
  await visit(page)
  const frame = await embed(page, baseURL!, 'word', 'new')
  expect(await outcome(page)).toBe('opened')
  await innerFrame(page).evaluate(async () => {
    const { desktop } = window as unknown as {
      desktop: { setDocPassword(path: string | null, password: string): Promise<unknown> }
    }
    await desktop.setDocPassword(null, 'secret')
  })
  await rename(page, 'Plan')
  await EDITORS.word.type(page, frame, 'typed ')
  const { bytes } = await save(page)
  expect(bytes.subarray(0, 4).toString('hex')).toBe('d0cf11e0')
})

const NEW_NAMES = { word: 'Plan.docx', excel: 'Plan.xlsx', powerpoint: 'Plan.pptx' }
for (const editor of NAMES)
  test(`${editor}: a new document takes the name that the application gives`, async ({
    page,
    baseURL,
  }) => {
    await visit(page)
    const frame = await embed(page, baseURL!, editor, 'new')
    expect(await outcome(page)).toBe('opened')
    expect(await rename(page, 'Plan')).toBe(NEW_NAMES[editor])
    if (editor === 'powerpoint') {
      await drawTextBox(page, frame)
      await page.keyboard.type('typed ')
    } else await EDITORS[editor].type(page, frame, 'typed ')
    await press(page, 's')
    if (editor === 'excel') await frame.locator('.co-dialog button.primary').click()
    await expect
      .poll(async () => (await received(page)).map(({ kind, name }) => [kind, name]))
      .toEqual([['document', NEW_NAMES[editor]]])
  })

const COMMENTS = {
  word: async (frame: FrameLocator, text: string) => {
    await frame.locator('.ProseMirror.doc-page p').first().dblclick()
    await frame.getByRole('button', { name: 'Review', exact: true }).click()
    await frame
      .getByRole('button', { name: /^New Comment/ })
      .first()
      .click()
    await frame.locator('.comment-compose textarea').fill(text)
    await frame.locator('.comment-compose button.primary').click()
  },
  excel: async (frame: FrameLocator, text: string) => {
    const pane = frame.locator('.threaded-comments-pane')
    if (!(await pane.isVisible())) {
      await frame.getByRole('button', { name: 'Review', exact: true }).click()
      await frame.locator('.ribbon-tool', { hasText: 'New Comment' }).click()
    }
    await pane.locator('textarea').first().fill(text)
    await pane.getByRole('button', { name: /^(Post|Reply)$/ }).click()
  },
  powerpoint: async (frame: FrameLocator, text: string) => {
    await frame.getByRole('button', { name: 'Review', exact: true }).click()
    const field = frame.locator('.comment-new textarea')
    if (!(await field.isVisible()))
      await frame
        .getByRole('button', { name: /Comment/ })
        .first()
        .click()
    await field.fill(text)
    await frame.locator('.comment-new button').click()
  },
}
for (const editor of NAMES)
  test(`${editor}: the name that the application gives is the author in the saved file`, async ({
    page,
    baseURL,
  }) => {
    await visit(page)
    const { name, file, type } = EDITORS[editor]
    const frame = await embed(
      page,
      baseURL!,
      editor,
      { name, bytes: file },
      { author: 'Kim Haneul' },
    )
    expect(await outcome(page)).toBe('opened')
    await COMMENTS[editor](frame, 'first remark')
    await set(page, { author: 'Lee Seojun' })
    if (editor === 'word') {
      await frame
        .locator('button.rb-big', { hasText: /^Track Changes$/ })
        .first()
        .click()
      await type(page, frame, 'tracked ')
    } else await COMMENTS[editor](frame, 'second remark')
    const { bytes } = await save(page)
    const text = textOf(bytes)
    expect(text).toContain('Kim Haneul')
    if (editor === 'word') {
      const parts = unzipSync(bytes)
      expect(strFromU8(parts['word/comments.xml']!)).toMatch(/w:author="Kim Haneul"/)
      expect(strFromU8(parts['word/document.xml']!)).toMatch(/<w:ins [^>]*w:author="Lee Seojun"/)
    } else expect(text).toContain('Lee Seojun')
  })

test('word: while viewing neither code nor an agent changes the document', async ({
  page,
  baseURL,
}) => {
  await visit(page)
  const { name, file } = EDITORS.word
  await embed(page, baseURL!, 'word', { name, bytes: file }, { mode: 'viewing' })
  expect(await outcome(page)).toBe('opened')
  const write = (text: string) =>
    innerFrame(page).evaluate((text) => {
      const body = document.querySelector('.ProseMirror.doc-page') as unknown as {
        editor: { commands: { insertContentAt(at: number, text: string): void } }
        textContent: string
      }
      body.editor.commands.insertContentAt(1, text)
      return body.textContent.includes(text)
    }, text)
  const insert = () => runAgentCommand(page, 'insert_content', { html: '<p>agent</p>' })
  expect(await write('intruder')).toBe(false)
  expect(JSON.stringify(await runAgentCommand(page, 'read_document'))).not.toContain('intruder')
  await expect(insert()).rejects.toThrow('viewing')
  await set(page, { mode: 'editing' })
  expect(await write('allowed')).toBe(true)
  await runAgentCommand(page, 'read_document')
  await insert()
})

test('word: shortcuts while viewing go by the letter and by the place of the key', async ({
  page,
  baseURL,
}) => {
  await visit(page)
  const { name, file } = EDITORS.word
  await embed(page, baseURL!, 'word', { name, bytes: file }, { mode: 'viewing' })
  expect(await outcome(page)).toBe('opened')
  const isTaken = (init: { key: string; code: string; shiftKey?: boolean }) =>
    innerFrame(page).evaluate((init) => {
      const onMac = /mac/i.test(navigator.platform)
      const modifier = { ctrlKey: !onMac, metaKey: onMac }
      const event = { ...init, ...modifier, bubbles: true, cancelable: true }
      let arrived = false
      document.body.addEventListener('keydown', () => (arrived = true), { once: true })
      document.body.dispatchEvent(new KeyboardEvent('keydown', event))
      return !arrived
    }, init)
  expect(await isTaken({ key: 'f', code: 'KeyE', shiftKey: true })).toBe(true)
  expect(await asksBeforeLeaving(page)).toBe(false)
  expect(await isTaken({ key: 'с', code: 'KeyC' })).toBe(false)
  expect(await isTaken({ key: 'и', code: 'KeyB' })).toBe(true)
})

for (const editor of NAMES)
  test(`${editor}: the application can set something while it stores a file`, async ({
    page,
    baseURL,
  }) => {
    await visit(page)
    const { name, file, type } = EDITORS[editor]
    const frame = await embed(page, baseURL!, editor, { name, bytes: file })
    expect(await outcome(page)).toBe('opened')
    await type(page, frame, 'typed ')
    await page.evaluate(() => {
      window.answer = () => window.editor.set({ mode: 'viewing' })
    })
    await press(page, 's')
    await expect.poll(async () => (await received(page)).length).toBe(1)
    await expect.poll(() => asksBeforeLeaving(page)).toBe(false)
  })

test('word: the ruler, which moves the margins, goes while viewing', async ({ page, baseURL }) => {
  await page.addInitScript(() => localStorage.setItem('aidocs.showRuler', '1'))
  await visit(page)
  const { name, file } = EDITORS.word
  const frame = await embed(page, baseURL!, 'word', { name, bytes: file })
  expect(await outcome(page)).toBe('opened')
  const margins = frame.locator('.ruler [role=slider]').filter({ visible: true })
  await expect(margins).not.toHaveCount(0)
  await set(page, { mode: 'viewing' })
  await expect(margins).toHaveCount(0)
})

test('powerpoint: a slide that was pasted before viewing cannot be taken out again', async ({
  page,
  baseURL,
  context,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await visit(page)
  const { name, file } = EDITORS.powerpoint
  const frame = await embed(page, baseURL!, 'powerpoint', { name, bytes: file })
  expect(await outcome(page)).toBe('opened')
  await frame.locator('.thumb').first().click()
  const call = (method: string, options: object) =>
    innerFrame(page).evaluate(
      ([method, options]) => {
        const { slidesApi } = window as unknown as {
          slidesApi: Record<string, (options: object) => Promise<unknown>>
        }
        return slidesApi[method]!({ fitWidthPx: 960, ...options })
      },
      [method, options] as const,
    )
  expect(await call('copySlides', { slideIndexes: [0] })).toBe(true)
  expect(await call('pasteSlide', { afterIndex: 0, mode: 'theme' })).not.toBeNull()
  await set(page, { mode: 'viewing' })
  await call('repasteSlide', { mode: 'picture' })
  const slides = (bytes: Uint8Array) =>
    Object.keys(unzipSync(bytes)).filter((part) => /^ppt\/slides\/slide\d+\.xml$/.test(part)).length
  await expect(frame.locator('.thumb').first()).toBeVisible()
  expect(slides((await save(page)).bytes)).toBe(slides(file) + 1)
})

test('powerpoint: the notes page takes no text while viewing', async ({ page, baseURL }) => {
  await visit(page)
  const { name, file } = EDITORS.powerpoint
  const viewing = { mode: 'viewing' } as const
  const frame = await embed(page, baseURL!, 'powerpoint', { name, bytes: file }, viewing)
  expect(await outcome(page)).toBe('opened')
  await sendSlidesCommand(page, 'view-notes')
  const notes = frame.locator('.notes-page-text')
  const write = async (text: string) => {
    await notes.click()
    await page.keyboard.type(text)
    return notes.inputValue()
  }
  expect(await write('intruder')).toBe('')
  expect(await asksBeforeLeaving(page)).toBe(false)
  await set(page, { mode: 'editing' })
  expect(await write('allowed')).toBe('allowed')
})

test('powerpoint: the grid that a reader chose is not written into the presentation', async ({
  page,
  baseURL,
}) => {
  await visit(page)
  const { name, file } = EDITORS.powerpoint
  const viewing = { mode: 'viewing' } as const
  const frame = await embed(page, baseURL!, 'powerpoint', { name, bytes: file }, viewing)
  expect(await outcome(page)).toBe('opened')
  await innerFrame(page).evaluate(async () => {
    const { slidesApi } = window as unknown as {
      slidesApi: { setViewSettings(settings: object): Promise<boolean> }
    }
    await slidesApi.setViewSettings({ snapToGrid: true, gridSpacingEmu: 100_000 })
  })
  await set(page, { mode: 'editing' })
  await EDITORS.powerpoint.type(page, frame, 'allowed ')
  const { bytes } = await save(page)
  expect(changedParts(file, bytes).changed).toEqual(['ppt/slides/slide1.xml'])
})

test('excel: the menu of a cell changes its language too', async ({ page, baseURL }) => {
  await visit(page)
  const { name, file } = EDITORS.excel
  const start = { language: 'de' } as const
  const frame = await embed(page, baseURL!, 'excel', { name, bytes: file }, start)
  expect(await outcome(page)).toBe('opened')
  const grid = frame.locator('canvas[id^=univer-sheet-main-canvas]')
  const menu = async () => {
    await grid.click({ position: { x: 110, y: 97 }, button: 'right' })
    const text = await frame.locator('body').innerText()
    await page.keyboard.press('Escape')
    return text
  }
  await expect.poll(menu).toContain('Kopieren')
  await set(page, { language: 'ja' })
  await expect.poll(menu).toContain('コピー')
  await set(page, { language: 'nl' })
  await expect.poll(menu).toContain('Copy')
})

function salesWithTableAndOutline() {
  const parts = unzipSync(sample('sales.xlsx'))
  const edit = (part: string, from: string, to: string) => {
    const text = strFromU8(parts[part]!)
    expect(text).toContain(from)
    parts[part] = strToU8(text.replace(from, to))
  }
  const main = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
  const relationships = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
  const columns = ['월', '지점', '매출', '원가', '이익', '이익률']
  parts['xl/tables/table1.xml'] = strToU8(
    `<table xmlns="${main}" id="1" name="Sales" displayName="Sales" ref="A1:F37"><autoFilter ref="A1:F37"/><tableColumns count="6">${columns.map((name, index) => `<tableColumn id="${index + 1}" name="${name}"/>`).join('')}</tableColumns></table>`,
  )
  parts['xl/worksheets/_rels/sheet1.xml.rels'] = strToU8(
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${relationships}/table" Target="/xl/tables/table1.xml"/></Relationships>`,
  )
  edit(
    '[Content_Types].xml',
    '</Types>',
    '<Override PartName="/xl/tables/table1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.table+xml"/></Types>',
  )
  edit(
    SHEET,
    '<sheetData>',
    '<cols><col min="4" max="4" width="12" outlineLevel="1"/></cols><sheetData>',
  )
  edit(SHEET, '<autoFilter ref="A1:F37"/>', '')
  edit(
    SHEET,
    '</worksheet>',
    `<tableParts xmlns:r="${relationships}" count="1"><tablePart r:id="rId1"/></tableParts></worksheet>`,
  )
  return Buffer.from(zipSync(parts))
}
for (const mode of ['editing', 'viewing'] as const)
  test(`excel: a table, an outline and a chart are on the screen while ${mode}`, async ({
    page,
    baseURL,
  }) => {
    await page.addInitScript(() => Object.assign(window, { __genofficeDebugHooks: true }))
    await visit(page)
    const file = { name: 'sales.xlsx', bytes: salesWithTableAndOutline() }
    const frame = await embed(page, baseURL!, 'excel', file, { mode })
    expect(await outcome(page)).toBe('opened')
    const tables = () =>
      innerFrame(page).evaluate(() => {
        const { univerAPI } = (window as unknown as { __genofficeDebug: { univerAPI: any } })
          .__genofficeDebug
        return univerAPI
          .getActiveWorkbook()
          .getSheets()
          .flatMap((sheet: any) => sheet.getSubTableInfos().map(({ name }: any) => name))
      })
    await expect.poll(tables).toEqual(['Sales'])
    await expect(frame.locator('.outline-gutter-cols')).toBeVisible()
    await frame.locator('[data-u-comp=slide-tab-item]').nth(1).click()
    await expect(frame.locator('.shape-editable').first()).toBeVisible()
  })

test('excel: while viewing no code changes the workbook either', async ({ page, baseURL }) => {
  await page.addInitScript(() => Object.assign(window, { __genofficeDebugHooks: true }))
  await visit(page)
  const { name, file } = EDITORS.excel
  await embed(page, baseURL!, 'excel', { name, bytes: file }, { mode: 'viewing' })
  expect(await outcome(page)).toBe('opened')
  const write = (text: string) =>
    innerFrame(page).evaluate(async (text) => {
      const { univerAPI } = (window as unknown as { __genofficeDebug: { univerAPI: any } })
        .__genofficeDebug
      const sheet = univerAPI.getActiveWorkbook().getActiveSheet()
      const attempts = [
        () => sheet.getRange('H2').setValue(text),
        () => sheet.insertRowsBefore(1, 1),
        () => univerAPI.undo(),
        () => sheet.setName(text),
      ]
      for (const attempt of attempts)
        await Promise.resolve()
          .then(attempt)
          .catch(() => {})
      return [sheet.getRange('H2').getValue(), sheet.getSheetName()]
    }, text)
  expect(await write('intruder')).toEqual([null, '매출'])
  await set(page, { mode: 'editing' })
  expect(await write('allowed')).not.toEqual([null, '매출'])
  await expect.poll(() => unsaved(page)).toEqual([true])
})

test('powerpoint: while viewing nothing sends the person to a button that is not there', async ({
  page,
  baseURL,
}) => {
  await visit(page)
  const { name, file } = EDITORS.powerpoint
  const viewing = { mode: 'viewing' } as const
  const frame = await embed(page, baseURL!, 'powerpoint', { name, bytes: file }, viewing)
  expect(await outcome(page)).toBe('opened')
  const bar = frame.locator('.read-only-bar')
  await expect(bar).toHaveText(/^This presentation is read-only\.(Edit Anyway)?$/)
  await expect(bar.getByRole('button')).toBeHidden()
  await set(page, { mode: 'editing' })
  await expect(bar).toBeHidden()
})

const DIALOGS = {
  word: async (page: Page, frame: FrameLocator) => {
    await frame.locator('.ProseMirror.doc-page p').first().click()
    await press(page, 'd')
  },
  excel: async (page: Page, frame: FrameLocator) => {
    await frame
      .locator('canvas[id^=univer-sheet-main-canvas]')
      .click({ position: { x: 110, y: 97 } })
    await press(page, '1')
  },
}
for (const editor of ['word', 'excel'] as const)
  test(`${editor}: a dialog that is open waits until editing is allowed again`, async ({
    page,
    baseURL,
  }) => {
    await visit(page)
    const { name, file } = EDITORS[editor]
    const frame = await embed(page, baseURL!, editor, { name, bytes: file })
    expect(await outcome(page)).toBe('opened')
    await DIALOGS[editor](page, frame)
    const dialog = frame.locator('.modal-backdrop, .dialog-backdrop')
    await expect(dialog).toBeVisible()
    await set(page, { mode: 'viewing' })
    await expect(dialog).toBeHidden()
    await page.keyboard.press('Enter')
    expect(await unsaved(page)).toEqual([])
    await set(page, { mode: 'editing' })
    await expect(dialog).toBeVisible()
  })

test('a request that the editor does not know is answered, and does not end in silence', async ({
  page,
  baseURL,
}) => {
  await visit(page)
  await embed(page, baseURL!, 'word', { name: 'report.docx', bytes: sample('report.docx') })
  expect(await outcome(page)).toBe('opened')
  await expect(set(page, { colour: 'red' } as never)).rejects.toThrow('no setting "colour"')
  await expect(rename(page, ' .docx')).rejects.toThrow('needs a name')
})
