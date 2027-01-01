import { expect, test, type FrameLocator, type Page } from '@playwright/test'
import { PDFDocument } from 'pdf-lib'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { fileWithParts, partsOf } from '../pdf-parts'
import { innerFrame, received } from './application'
import { sample } from './editor'
import { isReady, picturesOn, tab, tool } from './pdf'
import { ask, openForAgent, refusal, told, whileAsked } from './pdf-agent'

const LOCKED_FORMS = [
  'form-locked.pdf',
  'form-lock-rc4-40.pdf',
  'form-lock-rc4-128.pdf',
  'form-lock-aes-256.pdf',
  'form-lock-without-id.pdf',
  'form-lock-web-view.pdf',
  'form-lock-except-texts.pdf',
  'form-lock-values-apart.pdf',
]
const FORM = { user: 'open', owner: 'owner' }
const CONTRACT = { user: '열려라 café', owner: 'owner' }

const passwordQuestion = (frame: FrameLocator) =>
  frame.getByRole('dialog', { name: 'This PDF is encrypted' })
async function openLocked(page: Page, baseURL: string, name: string, password: string) {
  const frame = await openForAgent(page, baseURL, { name, bytes: sample(name) })
  await passwordQuestion(frame).locator('input').fill(password)
  await page.keyboard.press('Enter')
  await isReady(frame)
  return frame
}

async function contentsOf(file: Uint8Array, password?: string) {
  const loading = getDocument({ data: new Uint8Array(file), password, verbosity: 0 })
  try {
    const pdf = await loading.promise
    const page = await pdf.getPage(1)
    const { items } = await page.getTextContent()
    const annotations = await page.getAnnotations()
    return {
      text: items.map((item) => ('str' in item ? item.str : '')).join(' '),
      comments: annotations.flatMap(({ contentsObj }) => contentsObj?.str || []),
      values: annotations.flatMap(({ fieldValue }) => fieldValue ?? []),
      rights: await pdf.getPermissions(),
    }
  } catch (error) {
    return (error as Error).name
  } finally {
    await loading.destroy()
  }
}

const setName = (value: string) => ({
  ops: [{ op: 'setFormValue', value: { name: 'name', value } }],
})

for (const name of LOCKED_FORMS)
  for (const opener of ['user', 'owner'] as const)
    test(`${name}, opened with the ${opener} password: an agent reads, edits and saves it with both passwords`, async ({
      page,
      baseURL,
    }) => {
      const frame = await openLocked(page, baseURL!, name, FORM[opener])
      expect(await told(page, 'read_pages', { start: 1 })).toContain('Name')
      expect(await told(page, 'list_form_fields')).toContain('current value: 홍길동 Hong')
      await ask(page, 'apply_pdf_ops', setName('taken back'))
      await expect(frame.getByTitle('name', { exact: true })).toHaveValue('taken back')
      await ask(page, 'undo_pdf')
      expect(await told(page, 'list_form_fields')).toContain('current value: 홍길동 Hong')

      await ask(page, 'apply_pdf_ops', setName('Kim'))
      await ask(page, 'edit_text', { page: 1, old_text: 'City', new_text: 'Town' })
      await ask(page, 'add_note', { page: 1, text: 'from the agent', x: 300, y: 300 })
      await ask(page, 'insert_text', { page: 1, text: 'a new line', x: 300, y: 400 })
      await ask(page, 'save_pdf')
      const [saved] = await received(page)
      expect(await contentsOf(saved!.bytes)).toBe('PasswordException')
      const before = (await contentsOf(sample(name), FORM.user)) as { rights: unknown }
      for (const password of Object.values(FORM))
        expect(await contentsOf(saved!.bytes, password)).toMatchObject({
          text: expect.stringMatching(/Town.*a new line|a new line.*Town/),
          comments: expect.arrayContaining(['from the agent']),
          values: expect.arrayContaining(['Kim']),
        })
      expect(await contentsOf(saved!.bytes, FORM.user)).toMatchObject({ rights: before.rights })
      expect(await told(page, 'read_pages', { start: 1 })).toContain('Town')
    })

for (const name of ['form-lock-aes-256.pdf', 'form-lock-except-texts.pdf'])
  test(`${name}: an agent puts a picture in and changes it, and each save stays locked`, async ({
    page,
    baseURL,
  }) => {
    await openLocked(page, baseURL!, name, FORM.user)
    const url = `data:image/png;base64,${sample('stamp.png').toString('base64')}`
    const picture = { page: 1, image_number: 1 }
    const changes = [
      ['insert_image', { page: 1, url, x: 300, y: 300, width: 100 }, 100],
      ['crop_image', { ...picture, left: 0.5 }, 50],
      ['flip_image', { ...picture, axis: 'horizontal' }, 50],
      ['set_image_opacity', { ...picture, opacity: 0.5 }, 50],
      ['transform_image', { ...picture, x: 100, y: 100, width: 80 }, 80],
      ['replace_image', { ...picture, url }, 80],
    ] as const
    for (const [change, input] of changes) {
      await ask(page, change, input)
      await ask(page, 'save_pdf')
    }
    const files = await received(page)
    expect(files).toHaveLength(changes.length)
    for (const [index, [change, , width]] of changes.entries()) {
      const { bytes } = files[index]!
      expect(await contentsOf(bytes), change).toBe('PasswordException')
      for (const password of Object.values(FORM))
        expect(await picturesOn(bytes, 1, password), change).toEqual([
          expect.objectContaining({ width: expect.closeTo(width, 0) }),
        ])
    }
  })

for (const [name, password] of [
  ['contract-locked.pdf', CONTRACT.user],
  ['form-lock-arrange-only.pdf', FORM.user],
] as const)
  test(`${name}: what the owner forbids to change, an agent only reads`, async ({
    page,
    baseURL,
  }) => {
    await openLocked(page, baseURL!, name, password)
    const before = await told(page, 'read_pages', { start: 1 })
    expect(before.length).toBeGreaterThan(20)
    expect(await told(page, 'get_pdf_overview')).toMatch(/does not allow this .*: change/)
    for (const [command, input] of [
      ['insert_text', { page: 1, text: 'no', x: 100, y: 100 }],
      ['add_note', { page: 1, text: 'no', x: 100, y: 100 }],
      ['apply_pdf_ops', { ops: [{ op: 'deletePage', page: 1 }] }],
      ['extract_pages', { pages: '1' }],
      ['undo_pdf', {}],
      ['save_pdf', {}],
    ] as const)
      expect(await refusal(page, command, input), command).toContain('takes changes only after')
    expect(await refusal(page, 'find_sensitive_info', { mark: true })).toContain(
      'cannot be changed',
    )
    expect(await told(page, 'read_pages', { start: 1 })).toBe(before)
    expect(await page.evaluate(() => window.unsaved)).toEqual([])
  })

test('the owner opens what is forbidden to its readers, and an agent edits it', async ({
  page,
  baseURL,
}) => {
  const frame = await openLocked(page, baseURL!, 'contract-locked.pdf', CONTRACT.owner)
  expect(await told(page, 'get_pdf_overview')).not.toContain('does not allow')
  await ask(page, 'insert_text', { page: 1, text: 'from the agent', x: 100, y: 100 })
  for (const [command, input] of [
    ['extract_pages', { pages: '1' }],
    ['split_pages', { per_page: 2 }],
    ['merge_pages', { per_sheet: 2 }],
  ] as const)
    await whileAsked(frame, 'Confirm', ask(page, command, input))
  await ask(page, 'save_pdf')
  const files = await received(page)
  expect(files.map(({ kind }) => kind)).toEqual(['export', 'export', 'export', 'document'])
  for (const { bytes } of files) {
    expect(await contentsOf(bytes)).toBe('PasswordException')
    for (const password of Object.values(CONTRACT))
      expect(await contentsOf(bytes, password)).toMatchObject({
        text: expect.stringContaining('from the agent'),
      })
  }
})

test('an agent changes the pages of a locked PDF, keeps the lock and learns what is left out', async ({
  page,
  baseURL,
}) => {
  const named = { attached: 'prices', places: [0, 2] } as const
  const contract = fileWithParts({ title: 'Contract', value: 'Kim', ...named })
  const annex = fileWithParts({ title: 'Annex', value: 'Lee', ...named })
  const plain = await PDFDocument.load(contract)
  const { encryptDocument } = await import('../../../apps/pdf/src/main/pdf-crypt')
  const permissions = { printing: true, modifying: true, copying: true, annotating: true }
  encryptDocument(plain, { userPassword: FORM.user, ownerPassword: FORM.owner, permissions })
  const bytes = Buffer.from(await plain.save({ useObjectStreams: false }))
  const frame = await openForAgent(page, baseURL!, { name: 'contract.pdf', bytes })
  await passwordQuestion(frame).locator('input').fill(FORM.user)
  await page.keyboard.press('Enter')
  await isReady(frame)

  const LEFT_OUT = 'Could not be kept: links to removed pages.'
  const split = await whileAsked(frame, 'Confirm', told(page, 'split_pdf', { pages_per_file: 1 }))
  expect(split).toContain(LEFT_OUT)
  const parts = await received(page)
  expect(parts).toHaveLength(3)
  for (const [index, { bytes: part }] of parts.entries()) {
    expect(await contentsOf(part)).toBe('PasswordException')
    for (const password of Object.values(FORM))
      expect((await partsOf(part, password)).texts[0]).toContain(`Contract ${index + 1}`)
  }

  const picker = page.waitForEvent('filechooser')
  const replacing = whileAsked(frame, 'Confirm', told(page, 'replace_pages', { pages: '1' }))
  await (
    await picker
  ).setFiles({ name: 'annex.pdf', mimeType: 'application/pdf', buffer: Buffer.from(annex) })
  expect(await replacing).not.toContain('Could not be kept')
  await whileAsked(frame, 'Confirm', ask(page, 'set_page_size', { preset: 'A5' }))
  const half = { pages: '1', left: 0, top: 0, right: 1, bottom: 0.5 }
  await whileAsked(frame, 'Confirm', ask(page, 'crop_pages', half))
  await ask(page, 'apply_pdf_ops', { ops: [{ op: 'deletePage', page: 3 }] })
  expect(await ask(page, 'save_pdf')).toMatchObject({ ok: true, note: LEFT_OUT })
  const saved = (await received(page)).at(-1)!.bytes
  expect(await contentsOf(saved)).toBe('PasswordException')
  for (const password of Object.values(FORM))
    expect(await partsOf(saved, password)).toMatchObject({
      texts: ['Annex 1', 'Annex 2 | Annex draft', 'Contract 2 | Contract draft', 'Contract 3'],
      fields: ['name = Kim on 3', 'name_2 = Lee on 0'],
    })
})

test('a password that the person sets is on the files that an agent makes before it is saved', async ({
  page,
  baseURL,
}) => {
  const frame = await openLocked(page, baseURL!, 'form-locked.pdf', FORM.owner)
  const protection = frame.locator('.pdf-protect-dialog')
  await tab(frame, 'Annotate')
  await tool(frame, 'Protect')
  for (const field of await protection.locator('input[type=password]').all())
    await field.fill('new')
  await protection.getByRole('button', { name: 'Apply' }).click()
  await expect(protection).toHaveCount(0)
  await whileAsked(frame, 'Confirm', ask(page, 'merge_pages', { per_sheet: 2 }))
  const [sheets] = await received(page)
  expect(await contentsOf(sheets!.bytes, FORM.user)).toBe('PasswordException')
  expect(await contentsOf(sheets!.bytes, 'new')).toMatchObject({
    text: expect.stringContaining('홍길동 Hong'),
  })
})

test('an agent never learns the password, and waits for the person to enter it', async ({
  page,
  baseURL,
}) => {
  const plain = await PDFDocument.load(sample('form.pdf'))
  const { encryptDocument } = await import('../../../apps/pdf/src/main/pdf-crypt')
  const permissions = { printing: true, modifying: true, copying: false, annotating: true }
  encryptDocument(plain, { userPassword: 'READER-pw', ownerPassword: 'OWNER-pw', permissions })
  const bytes = Buffer.from(await plain.save({ useObjectStreams: false }))
  const said: string[] = []
  page.on('console', (message) => said.push(message.text()))
  page.on('request', (request) => said.push(request.url(), request.postData() ?? ''))
  const frame = await openForAgent(page, baseURL!, { name: 'secret.pdf', bytes })
  const hear = async (name: string, input?: object) => {
    const answer = await ask(page, name, input).then(
      JSON.stringify,
      (error: Error) => error.message,
    )
    said.push(answer)
    return answer
  }
  const enter = async (password: string) => {
    await passwordQuestion(frame).locator('input').fill(password)
    await page.keyboard.press('Enter')
  }
  await expect(passwordQuestion(frame)).toBeVisible()
  const waiting = hear('get_pdf_overview')
  await enter('WRONG-pw')
  await expect(passwordQuestion(frame).getByRole('alert')).toBeVisible()
  await enter('READER-pw')
  expect(await waiting).toMatch(/secret\.pdf.*password that the user entered: copy\./)

  for (const [name, input] of [
    ['get_pdf_overview', {}],
    ['read_pages', { start: 1 }],
    ['read_annotations', {}],
    ['list_form_fields', {}],
    ['list_page_images', {}],
    ['get_pdf_selection', {}],
    ['search_text', { query: 'pw' }],
    ['edit_text', { page: 1, old_text: 'no such words', new_text: 'x' }],
    ['edit_text', { page: 1, old_text: 'City', new_text: 'Town' }],
    ['undo_pdf', {}],
    ['apply_pdf_ops', setName('Kim')],
    ['save_pdf', {}],
    ['read_pages', { start: 1 }],
  ] as const)
    await hear(name, input)
  await whileAsked(frame, 'Confirm', hear('set_page_size', { preset: 'A5' }))
  await page.evaluate(() => {
    window.answer = () => {
      throw new Error('The shelf is full')
    }
  })
  await hear('apply_pdf_ops', setName('Lee'))
  expect(await hear('save_pdf')).toContain('The shelf is full')
  const kept = await innerFrame(page).evaluate(() => JSON.stringify([localStorage, sessionStorage]))
  const all = [...said, kept].join('\n')
  expect(all).toContain('current value: 홍길동 Hong')
  expect(all).not.toMatch(/(WRONG|READER|OWNER)-pw/)
})
