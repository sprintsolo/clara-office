import { readFileSync } from 'node:fs'
import { expect, test, type FrameLocator, type Page } from '@playwright/test'
import { strFromU8, unzipSync } from 'fflate'
import { PDFDocument } from 'pdf-lib'
import type { PdfApi } from '../../../apps/pdf/src/shared/ipc'
import type { AgentTool } from '../../embed/agent-tools'
import { innerFrame, press, received, refuseWith } from './application'
import { sample } from './editor'
import {
  commentsIn,
  draw,
  drawnLetters,
  fillForm,
  goTo,
  GUIDE,
  isReady,
  KOREAN_FONT,
  note,
  select,
  sheet,
  tab,
  textOf,
  tool,
  valuesIn,
  watchDrawnLetters,
  withRoomToShrink,
} from './pdf'
import { fileWithParts } from '../pdf-parts'
import { ask, everythingRead, openForAgent, question, refusal, told, whileAsked } from './pdf-agent'

const toolsFile = readFileSync(new URL('../../dist/agent-tools.js', import.meta.url), 'utf8')
const { agentTools } = (await import(`data:text/javascript,${encodeURIComponent(toolsFile)}`)) as {
  agentTools: { pdf: AgentTool[] }
}

const PNG = `data:image/png;base64,${sample('stamp.png').toString('base64')}`
const PAGES = 5
const BY_AGENT = 'written by the agent'
const insertion = { page: 5, text: BY_AGENT, x: 100, y: 500 }
const showsInsertion = (frame: FrameLocator) => sheet(frame, 5).getByText(BY_AGENT)

async function openGuide(page: Page, baseURL: string, settings = {}) {
  const frame = await openForAgent(page, baseURL, GUIDE, settings)
  await isReady(frame)
  return frame
}
async function guideWithPicture() {
  const pdf = await PDFDocument.load(GUIDE.bytes)
  const picture = await pdf.embedPng(sample('stamp.png'))
  pdf.getPage(4).drawImage(picture, { x: 100, y: 200, width: 100, height: 100 })
  return { name: 'guide.pdf', bytes: Buffer.from(await pdf.save({ useObjectStreams: false })) }
}
async function holdCheckOfLetters(frame: FrameLocator) {
  const editor = frame.locator('body')
  await editor.evaluate(() => {
    const { pdfApi } = window as unknown as { pdfApi: Pick<PdfApi, 'canDrawText'> }
    const { canDrawText } = pdfApi
    const mayGoOn = new Promise((resolve) => window.addEventListener('go-on', resolve))
    pdfApi.canDrawText = (text) => mayGoOn.then(() => canDrawText(text))
  })
  return () => editor.evaluate(() => void window.dispatchEvent(new Event('go-on')))
}
const idIn = (answer: string) => /\b[PT]d\w+/.exec(answer)![0]

test('an agent reads the text, comments, fields and pages, with what is not saved yet', async ({
  page,
  baseURL,
}) => {
  const frame = await openGuide(page, baseURL!)
  const text = await told(page, 'read_pages', { start: 1, end: PAGES })
  expect(text).toContain('Feed the starter at six in the evening.')
  expect(await told(page, 'read_annotations')).toContain('Does this hold in winter?')
  expect(await told(page, 'list_form_fields')).toContain('name (text, page 4)')
  expect(await told(page, 'get_pdf_overview')).toMatch(/5 pages.*note thread/s)

  await note(page, frame, [0.3, 0.3], 'Ask the mill')
  await fillForm(page, frame, 'Kim')
  await ask(page, 'edit_text', { page: 2, old_text: 'eight weeks', new_text: 'nine weeks' })
  await ask(page, 'insert_text', insertion)
  await ask(page, 'insert_blank_page', { after_page: 1 })

  expect(await told(page, 'read_annotations')).toContain('Ask the mill')
  const fields = await told(page, 'list_form_fields')
  expect(fields).toContain('current value: Kim')
  expect(fields).toContain('current value: Rye bread')
  expect(await told(page, 'read_pages', { start: 2 })).toContain('nine weeks')
  expect(await told(page, 'list_inserted_text')).toContain(BY_AGENT)
  expect(await told(page, 'get_pdf_overview')).toMatch(/6 pages.*by original number: 1, 6, 2, 3/s)
  expect(await told(page, 'read_pages', { start: 2 })).toContain('New blank page, not saved yet: 6')
  await ask(page, 'apply_pdf_ops', { ops: [{ op: 'deletePage', page: 3 }] })
  expect(await told(page, 'search_text', { query: 'morning' })).toContain(
    'Deleted, not saved yet: page 3',
  )
  expect(await received(page)).toEqual([])

  await goTo(frame, 4)
  await tab(frame, 'Form Design')
  await frame.locator('.pdf-formdesign-field[title="name"]').click()
  await expect(frame.locator('.pdf-formdesign-props')).toBeVisible()
  for (const [command, input] of [
    ['save_pdf', {}],
    ['set_page_size', { preset: 'A5' }],
    ['extract_pages', { pages: '1' }],
  ] as const)
    expect(await refusal(page, command, input)).toContain('setting up a form field')
  await page.keyboard.press('Delete')
  await expect.poll(() => told(page, 'list_form_fields')).toContain('name: removed, not saved yet')
})

test('every command that changes something is undone by one undo of the agent', async ({
  page,
  baseURL,
}) => {
  test.setTimeout(180_000)
  const frame = await openForAgent(page, baseURL!, await guideWithPicture())
  await isReady(frame)
  const added = idIn(await told(page, 'insert_text', insertion))
  const comment = idIn(await told(page, 'add_note', { page: 1, text: 'agent', x: 90, y: 90 }))
  const picture = { page: 5, image_number: 1 }
  const paragraph = { page: 3, paragraph_text: 'Croissants need' }
  const field = { name: 'phone', kind: 'text', page: 1, x: 90, y: 300, width: 90, height: 20 }
  const changes: [name: string, input: object][] = [
    ['markup_text', { page: 2, text: 'starter', type: 'highlight', all: true }],
    ['delete_markup', { page: 2 }],
    ['add_note', { page: 1, text: 'another', anchor_text: 'Welcome' }],
    ['reply_note', { page: 2, note_id: 'S22', text: 'reply' }],
    ['edit_note', { page: 1, note_id: comment, text: 'edited' }],
    ['delete_note', { page: 3, note_id: 'S23' }],
    ['edit_text', { page: 2, old_text: 'eight weeks', new_text: 'nine weeks' }],
    ['edit_block', { ...paragraph, new_text: 'Croissants need twenty minutes.' }],
    ['move_text_block', { ...paragraph, dx: 10, dy: 10 }],
    ['insert_text', { page: 1, text: 'more', x: 100, y: 500 }],
    ['add_form_mark', { page: 4, kind: 'check', anchor_text: 'Sliced' }],
    ['edit_inserted_text', { id: added, text: 'changed' }],
    ['move_inserted_text', { id: added, dx: 5 }],
    ['delete_inserted_text', { id: added }],
    ['insert_image', { page: 1, url: PNG }],
    ['transform_image', { ...picture, x: 50, y: 50 }],
    ['rotate_image', picture],
    ['flip_image', { ...picture, axis: 'horizontal' }],
    ['crop_image', { ...picture, left: 0.5 }],
    ['set_image_opacity', { ...picture, opacity: 0.5 }],
    ['remove_image_background', picture],
    ['replace_image', { ...picture, url: PNG }],
    ['delete_image', picture],
    ['insert_blank_page', { after_page: 0 }],
    [
      'apply_pdf_ops',
      {
        ops: [
          { op: 'rotatePages', pages: [1], dir: 90 },
          { op: 'deletePage', page: 2 },
          { op: 'setFormValue', value: { name: 'name', value: 'Kim' } },
        ],
      },
    ],
    ['apply_pdf_ops', { ops: [{ op: 'addFormField', field }] }],
    ['set_watermark', { text: 'DRAFT' }],
    ['set_header_footer', { header_left: 'left', page_number: true }],
  ]
  const state = async () => [
    ...(await everythingRead(page, PAGES)),
    (await told(page, 'get_pdf_overview')).replace(/viewing page \d+/, ''),
  ]
  const before = await state()
  for (const [name, input] of changes) {
    await ask(page, name, input)
    expect(await state(), name).not.toEqual(before)
    await ask(page, 'undo_pdf')
    expect(await state(), `${name}, undone`).toEqual(before)
  }
})

test('an agent writes headers and watermarks in Korean with the letters of the editor', async ({
  page,
  baseURL,
}) => {
  await watchDrawnLetters(page)
  await page.route(KOREAN_FONT, (route) => route.abort())
  const frame = await openGuide(page, baseURL!)
  const drawn = sheet(frame).locator('.pdf-stamp-preview')
  const commands = [
    ['set_watermark', { text: '초안' }],
    ['set_header_footer', { header_left: '한빛상사' }],
  ] as const
  for (const [command, input] of commands)
    expect(await refusal(page, command, input)).toContain('Korean letters could not be downloaded')
  await expect(drawn).toHaveCount(0)

  await page.unroute(KOREAN_FONT)
  await page.route(KOREAN_FONT, async (route) => {
    await page.evaluate(() => window.editor.set({ mode: 'viewing' }))
    await route.continue()
  })
  expect(await refusal(page, ...commands[0])).toContain('cannot be changed')
  await page.evaluate(() => window.editor.set({ mode: 'editing' }))
  for (const [command, input] of commands) await ask(page, command, input)
  await expect(drawn).toHaveCount(2)
  const letters = await drawnLetters(innerFrame(page))
  expect(letters.map(({ text }) => text)).toEqual(expect.arrayContaining(['초안', '한빛상사']))
  expect(letters.filter(({ isOfClara }) => !isOfClara)).toEqual([])
})

test('the person sees the change of an agent, and both take it back', async ({ page, baseURL }) => {
  const frame = await openGuide(page, baseURL!)
  await ask(page, 'goto_page', { page: 5 })
  expect(await ask(page, 'get_pdf_selection')).toEqual({ page: 5 })
  await ask(page, 'insert_text', insertion)
  await expect(showsInsertion(frame)).toBeVisible()
  await expect.poll(() => page.evaluate(() => window.unsaved)).toEqual([true])
  await ask(page, 'undo_pdf')
  await expect(showsInsertion(frame)).toHaveCount(0)
  expect(await refusal(page, 'undo_pdf')).toContain('there is no change of yours')

  await ask(page, 'insert_text', insertion)
  await page.locator('iframe').focus()
  await press(page, 'z')
  await expect(showsInsertion(frame)).toHaveCount(0)
  expect(await refusal(page, 'undo_pdf')).toContain('there is no change of yours')
})

test('an agent does not undo what the person did after it', async ({ page, baseURL }) => {
  const frame = await openGuide(page, baseURL!)
  await ask(page, 'insert_text', insertion)
  await goTo(frame, 1)
  await draw(page, frame, 'Rectangle', [0.4, 0.4], [0.6, 0.6])
  expect(await refusal(page, 'undo_pdf')).toContain('the user has edited since your last change')
  await press(page, 'z')
  await expect.poll(() => refusal(page, 'undo_pdf')).toBe('not refused')
  expect(await told(page, 'list_inserted_text')).not.toContain(BY_AGENT)
})

test('an agent hears what the person selected', async ({ page, baseURL }) => {
  const frame = await openGuide(page, baseURL!)
  await goTo(frame, 2)
  await select(page, frame, 'Feed the starter')
  expect(await ask(page, 'get_pdf_selection')).toMatchObject({
    page: 2,
    text: expect.stringContaining('Feed the starter'),
  })
})

test('an agent waits for no lost words: it is refused while the person writes a comment or text', async ({
  page,
  baseURL,
}) => {
  const frame = await openGuide(page, baseURL!)
  await draw(page, frame, 'Note', [0.3, 0.3])
  const box = frame.locator('.pdf-note-draft-box textarea')
  await box.fill('half a')
  expect(await refusal(page, 'insert_text', insertion)).toContain('the user is typing')
  await expect(box).toHaveValue('half a')
  await page.keyboard.press('ControlOrMeta+Enter')
  await ask(page, 'insert_text', insertion)
  expect(await told(page, 'read_annotations')).toContain('half a')

  await showsInsertion(frame).dblclick()
  const text = frame.locator('.pdf-static-text-dialog')
  await text.locator('textarea').fill('written by the person')
  const expectRefused = async () => {
    for (const command of ['undo_pdf', 'save_pdf'])
      expect(await refusal(page, command)).toContain('the user is typing')
  }
  await expectRefused()
  const goOn = await holdCheckOfLetters(frame)
  await text.getByRole('button', { name: 'OK' }).click()
  await expectRefused()
  await goOn()
  await expect(text).toBeHidden()
  expect(await told(page, 'list_inserted_text')).toContain('written by the person')
})

test('what changes the file at once is asked of the person first, and is undone', async ({
  page,
  baseURL,
}) => {
  const frame = await openGuide(page, baseURL!)
  const heightOfPage = () =>
    sheet(frame).evaluate(({ clientHeight, clientWidth }) => clientHeight / clientWidth)
  const tall = await heightOfPage()
  const crop = { pages: '1', left: 0, top: 0, right: 1, bottom: 0.5 }
  await ask(page, 'insert_text', insertion)
  const declined = refusal(page, 'crop_pages', crop)
  expect(await whileAsked(frame, 'Cancel', declined)).toContain('declined')
  await expect.poll(heightOfPage).toBeCloseTo(tall, 1)
  expect(await told(page, 'list_inserted_text')).toContain(BY_AGENT)

  await whileAsked(frame, 'Confirm', ask(page, 'crop_pages', crop))
  await expect.poll(heightOfPage).toBeCloseTo(tall / 2, 1)
  const choose = async <T>(command: Promise<T>, buffer: Buffer) => {
    const picker = page.waitForEvent('filechooser')
    const replaced = whileAsked(frame, 'Confirm', command)
    await (await picker).setFiles({ name: 'new.pdf', mimeType: 'application/pdf', buffer })
    return replaced
  }
  const replacing = { pages: '2' }
  const noPdf = refusal(page, 'replace_pages', replacing)
  expect(await choose(noPdf, Buffer.from('no PDF'))).not.toBe('not refused')
  await ask(page, 'undo_pdf')
  await expect.poll(heightOfPage).toBeCloseTo(tall, 1)
  expect(await told(page, 'read_pages', { start: 5 })).toContain(BY_AGENT)

  await whileAsked(frame, 'Confirm', ask(page, 'set_page_size', { preset: 'Letter' }))
  await expect.poll(heightOfPage).toBeCloseTo(11 / 8.5, 1)
  await choose(ask(page, 'replace_pages', replacing), Buffer.from(sample('form.pdf')))
  expect(await told(page, 'read_pages', { start: 2 })).toContain('City')
})

test('a file is still chosen when the save before it took too long for the browser', async ({
  page,
  baseURL,
}) => {
  const frame = await openGuide(page, baseURL!)
  await innerFrame(page).evaluate(() =>
    Object.defineProperty(navigator, 'userActivation', { value: { isActive: false } }),
  )
  const replaced = whileAsked(frame, 'Confirm', ask(page, 'replace_pages', { pages: '2' }))
  const picker = page.waitForEvent('filechooser')
  await frame.getByRole('button', { name: 'Choose File…' }).click()
  const buffer = Buffer.from(sample('form.pdf'))
  await (await picker).setFiles({ name: 'new.pdf', mimeType: 'application/pdf', buffer })
  await replaced
  expect(await told(page, 'read_pages', { start: 2 })).toContain('City')
})

test('a command that ends the undo history says so when it fails, and names what was lost', async ({
  page,
  baseURL,
}) => {
  const frame = await openGuide(page, baseURL!)
  await ask(page, 'insert_text', { ...insertion, text: 'Bread 🍞 of the day' })
  const crop = told(page, 'crop_pages', { pages: '1', left: 0, top: 0, right: 1, bottom: 0.5 })
  expect(await whileAsked(frame, 'Confirm', crop)).toMatch(/are gone: page 5/)
  await ask(page, 'insert_text', insertion)
  await refuseWith(page, 'The shelf is full')
  const refused = whileAsked(frame, 'Confirm', refusal(page, 'extract_pages', { pages: '1' }))
  expect(await refused).toMatch(/The shelf is full.*undo_pdf no longer reaches them/)
  expect(await told(page, 'read_pages', { start: 5 })).toContain(BY_AGENT)
})

test('a command that fails still names what the save before it could not keep', async ({
  page,
  baseURL,
}) => {
  const parts = { title: 'Contract', value: 'Kim', attached: 'prices', places: [0, 2] } as const
  const bytes = Buffer.from(fileWithParts(parts))
  const frame = await openForAgent(page, baseURL!, { name: 'contract.pdf', bytes })
  await isReady(frame)
  await ask(page, 'apply_pdf_ops', { ops: [{ op: 'deletePage', page: 2 }] })
  await refuseWith(page, 'The shelf is full')
  const refused = whileAsked(frame, 'Confirm', refusal(page, 'extract_pages', { pages: '1' }))
  expect(await refused).toMatch(/The shelf is full.*Could not be kept: links to removed pages\./)
})

test('the caret of the person stays in the form while an agent changes another page', async ({
  page,
  baseURL,
}) => {
  const frame = await openGuide(page, baseURL!)
  await goTo(frame, 4)
  await frame.getByTitle('name', { exact: true }).click()
  await page.keyboard.type('Kim')
  await ask(page, 'insert_text', { page: 1, text: BY_AGENT, x: 100, y: 500 })
  await page.keyboard.type(' Dana')
  await expect.poll(() => told(page, 'list_form_fields')).toContain('current value: Kim Dana')
})

test('pages that an agent takes out reach the application as a file of their own', async ({
  page,
  baseURL,
}) => {
  const frame = await openGuide(page, baseURL!)
  await ask(page, 'insert_text', { ...insertion, page: 2 })
  const answer = await whileAsked(frame, 'Confirm', told(page, 'extract_pages', { pages: '2' }))
  expect(answer).toContain('given to the user as a new file')
  expect(answer).not.toMatch(/\/work|saved/)
  const files = await received(page)
  expect(files.map(({ kind }) => kind)).toEqual(['export'])
  expect(await textOf(files[0]!.bytes, 1)).toContain(BY_AGENT)
  expect(await page.evaluate(() => window.unsaved)).toEqual([true])

  for (const [name, input] of [
    ['split_pdf', { pages_per_file: 3 }],
    ['split_pages', { per_page: 2 }],
    ['merge_pages', { per_sheet: 2 }],
  ] as const)
    await whileAsked(frame, 'Confirm', ask(page, name, input))
  const made = (await received(page)).slice(1).map(({ bytes }) => PDFDocument.load(bytes))
  const pages = (await Promise.all(made)).map((pdf) => pdf.getPageCount())
  expect(pages).toEqual([3, 2, 10, 3])
  expect(await told(page, 'get_pdf_overview')).toContain('5 pages')
})

test('files that the person makes have what the agent changed, and it stays unsaved', async ({
  page,
  baseURL,
}) => {
  test.setTimeout(180_000)
  const document = await withRoomToShrink(GUIDE.bytes)
  const bytes = Buffer.from(await document.save({ useObjectStreams: false }))
  const frame = await openForAgent(page, baseURL!, { name: 'guide.pdf', bytes })
  await isReady(frame)
  const pictures = async () => {
    const sets = () => page.evaluate(() => window.receivedSets)
    const { length } = await sets()
    await tab(frame, 'Home')
    await tool(frame, 'PDF Converter')
    await frame.getByRole('menuitem', { name: 'Export as PNG' }).click()
    await expect.poll(async () => (await sets()).length, { timeout: 30_000 }).toBe(length + 1)
    return (await sets())[length]!.files.map(({ bytes }) => bytes.join())
  }
  const before = await pictures()
  await ask(page, 'insert_text', insertion)
  const after = await pictures()
  expect(after.map((picture, i) => picture === before[i])).toEqual([true, true, true, true, false])

  await ask(page, 'edit_text', { page: 2, old_text: 'eight weeks', new_text: 'nine weeks' })
  await tab(frame, 'Pages')
  await tool(frame, 'Reduce file size')
  await question(frame).getByRole('button', { name: 'Save', exact: true }).click()
  await expect.poll(async () => (await received(page)).length).toBe(1)
  await tab(frame, 'Home')
  await tool(frame, 'PDF Converter')
  await frame.getByRole('menuitem', { name: 'PDF to Word' }).click()
  await question(frame).getByRole('button', { name: 'Save', exact: true }).click()
  await expect.poll(async () => (await received(page)).length, { timeout: 30_000 }).toBe(2)
  const [smaller, converted] = await received(page)
  expect(smaller).toMatchObject({ name: 'guide-small.pdf', kind: 'export' })
  expect(await textOf(smaller!.bytes, 2)).toContain('nine weeks')
  expect(await textOf(smaller!.bytes, 5)).toContain(BY_AGENT)
  expect(converted).toMatchObject({ name: 'guide.docx', kind: 'export' })
  const words = strFromU8(unzipSync(converted!.bytes)['word/document.xml']!).replace(/<[^>]+>/g, '')
  expect(words).toContain('nine weeks')
  expect(words).toContain(BY_AGENT)
  expect(await page.evaluate(() => window.unsaved.at(-1))).toBe(true)
})

test('an agent saves the PDF, and hears when the application refuses the file', async ({
  page,
  baseURL,
}) => {
  await openGuide(page, baseURL!)
  await ask(page, 'insert_text', insertion)
  await ask(page, 'add_note', { page: 1, text: 'from the agent', x: 90, y: 90 })
  await ask(page, 'apply_pdf_ops', {
    ops: [{ op: 'setFormValue', value: { name: 'name', value: 'Kim' } }],
  })
  await ask(page, 'save_pdf')
  const [saved, ...others] = await received(page)
  expect(others).toEqual([])
  expect(saved).toMatchObject({ kind: 'document', name: GUIDE.name })
  expect(await textOf(saved!.bytes, 5)).toContain(BY_AGENT)
  expect(await commentsIn(saved!.bytes)).toContainEqual(
    expect.objectContaining({ page: 1, contents: 'from the agent' }),
  )
  expect(await valuesIn(saved!.bytes)).toMatchObject({ name: 'Kim' })

  await refuseWith(page, 'The shelf is full')
  await ask(page, 'insert_text', { ...insertion, text: 'again' })
  expect(await refusal(page, 'save_pdf')).toContain('The shelf is full')
})

test('while the PDF is only viewed, an agent reads and changes nothing', async ({
  page,
  baseURL,
}) => {
  await openGuide(page, baseURL!)
  await ask(page, 'insert_text', insertion)
  await page.evaluate(() => window.editor.set({ mode: 'viewing' }))
  const before = await everythingRead(page, PAGES)
  for (const { name } of agentTools.pdf) {
    if (/^(read|get|list|search|find|goto)_/.test(name)) continue
    expect(await refusal(page, name), name).toContain('open for viewing only')
  }
  expect(await refusal(page, 'find_sensitive_info', { mark: true })).toContain('cannot be changed')
  await ask(page, 'goto_page', { page: 3 })
  expect(await everythingRead(page, PAGES)).toEqual(before)
  await page.evaluate(() => window.editor.set({ mode: 'editing' }))
  await expect.poll(() => refusal(page, 'undo_pdf')).toBe('not refused')
})

test('an agent marks nothing in a PDF that is only viewed since the command began', async ({
  page,
  baseURL,
}) => {
  const pdf = await PDFDocument.create()
  for (let i = 0; i < 150; i++) pdf.addPage().drawText(`person${i}@example.com`, { x: 50, y: 500 })
  const bytes = Buffer.from(await pdf.save())
  await isReady(await openForAgent(page, baseURL!, { name: 'addresses.pdf', bytes }))
  const answer = refusal(page, 'find_sensitive_info', { mark: true })
  await page.waitForTimeout(30)
  await page.evaluate(() => window.editor.set({ mode: 'viewing' }))
  expect(await answer).toContain('cannot be changed')
  expect(await page.evaluate(() => window.unsaved)).toEqual([])
})

test('what the person agrees to is not done once the PDF is only viewed, and undo still works', async ({
  page,
  baseURL,
}) => {
  const frame = await openGuide(page, baseURL!)
  await ask(page, 'insert_text', insertion)
  const crop = refusal(page, 'crop_pages', { pages: '1', left: 0, top: 0, right: 1, bottom: 0.5 })
  await expect(question(frame)).toBeVisible()
  await page.evaluate(() => window.editor.set({ mode: 'viewing' }))
  expect(await whileAsked(frame, 'Confirm', crop)).toContain('cannot be changed')
  await page.evaluate(() => window.editor.set({ mode: 'editing' }))
  await ask(page, 'undo_pdf')
  expect(await told(page, 'list_inserted_text')).not.toContain(BY_AGENT)
})

test('every command is refused until the application allows agents', async ({ page, baseURL }) => {
  await openGuide(page, baseURL!, { agents: undefined })
  const refuseAll = async () => {
    for (const { name } of agentTools.pdf)
      expect(await refusal(page, name), name).toContain('does not allow agents')
  }
  await refuseAll()
  await page.evaluate(() => window.editor.set({ agents: true }))
  await ask(page, 'insert_text', insertion)
  await page.evaluate(() => window.editor.set({ agents: false }))
  await refuseAll()
})

test('a command that cannot be carried out says why, and changes nothing', async ({
  page,
  baseURL,
}) => {
  const frame = await openGuide(page, baseURL!)
  const before = await everythingRead(page, PAGES)
  for (const [name, input, reason] of [
    ['format_disk', {}, /it has .*read_pages/],
    ['generate_image', { prompt: 'a loaf' }, /it has .*insert_image/],
    ['goto_page', { place: 1 }, /Unrecognized key: "place"/],
    ['read_pages', { start: 9 }, /9/],
    [
      'edit_text',
      { page: 2, old_text: 'no such words', new_text: 'x' },
      /no such words|not found/i,
    ],
    ['insert_image', { page: 1, url: 'https://example.com/a.png' }, /from another site/],
    ['transform_image', { page: 1, image_number: 1, x: 1 }, /no embedded images/],
    ['apply_pdf_ops', { ops: [{ op: 'redact', page: 1 }] }, /Nothing was applied/],
    [
      'apply_pdf_ops',
      {
        ops: [
          { op: 'deletePage', page: 1 },
          { op: 'deletePage', page: 99 },
        ],
      },
      /Nothing was applied/,
    ],
  ] as [string, object, RegExp][])
    expect(await refusal(page, name, input), name).toMatch(reason)
  expect(await everythingRead(page, PAGES)).toEqual(before)
  await expect(question(frame)).toHaveCount(0)
})

test('an agent marks what looks private, and nothing is called redacted', async ({
  page,
  baseURL,
}) => {
  const pdf = await PDFDocument.load(GUIDE.bytes)
  pdf.getPage(4).drawText('dana@example.com', { x: 100, y: 200 })
  const bytes = Buffer.from(await pdf.save({ useObjectStreams: false }))
  const frame = await openForAgent(page, baseURL!, { name: 'guide.pdf', bytes })
  await isReady(frame)
  const marks = () =>
    innerFrame(page).evaluate(() => document.querySelectorAll('.pdf-redaction-mark').length)
  const answer = await told(page, 'find_sensitive_info', { patterns: ['email'], mark: true })
  expect(answer).toContain('dana@example.com')
  expect(answer).not.toMatch(/\bredacted\b|removed/i)
  await ask(page, 'goto_page', { page: 5 })
  await expect.poll(marks).toBe(1)
  const crop = { pages: '1', left: 0, top: 0, right: 1, bottom: 0.5 }
  expect(await refusal(page, 'crop_pages', crop)).toContain('marks for redaction')
  expect(await ask(page, 'save_pdf')).toMatchObject({ note: expect.stringContaining('redaction') })
  await ask(page, 'undo_pdf')
  await expect.poll(marks).toBe(0)
  expect(await told(page, 'read_pages', { start: 5 })).toContain('dana@example.com')
})
