import { expect, test } from '@playwright/test'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { encryptOoxml } from '../../../packages/electron-utils/src/ooxml-encryption'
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
  site,
  untilAskedToStoreWithoutAnswering,
  visit,
} from './application'
import { changedParts, collectDownloads, sample } from './editor'

for (const editor of NAMES) {
  const { name, file, part, changed, ready, type } = EDITORS[editor]

  test(`${editor}: another site opens a file, and a save waits for its answer`, async ({
    page,
    baseURL,
  }) => {
    const problems = await visit(page)
    const downloads = collectDownloads(page)
    const frame = await embed(page, baseURL!, editor, { name, bytes: file })
    expect(await outcome(page)).toBe('opened')
    await expect(ready(frame)).toBeVisible()

    await type(page, frame, 'refused ')
    await refuseWith(page, 'The shelf is full')
    await press(page, 's')
    await expect(frame.getByText(/The shelf is full/).first()).toBeVisible()
    expect(await received(page)).toEqual([])
    expect(await asksBeforeLeaving(page)).toBe(true)

    await accept(page)
    await press(page, 's')
    await expect.poll(async () => (await received(page)).length).toBe(1)
    await expect.poll(() => asksBeforeLeaving(page)).toBe(false)
    const [saved] = await received(page)
    expect(saved).toMatchObject({ kind: 'document', name })
    const parts = changedParts(file, saved!.bytes)
    expect(parts.after(part)).toContain('refused')
    expect(parts.changed.filter((each) => !changed.test(each))).toEqual([])
    expect(downloads).toEqual([])
    expect(problems).toEqual([])
  })

  test(`${editor}: another site starts a new document`, async ({ page, baseURL }) => {
    await visit(page)
    const downloads = collectDownloads(page)
    const frame = await embed(page, baseURL!, editor, 'new')
    expect(await outcome(page)).toBe('opened')
    if (editor === 'powerpoint') {
      await drawTextBox(page, frame)
      await page.keyboard.type('begun')
    } else await type(page, frame, 'begun')
    await refuseWith(page, 'The shelf is full')
    await press(page, 's')
    if (editor === 'excel') await frame.locator('.co-dialog button.primary').click()
    await expect(frame.getByText(/The shelf is full/).first()).toBeVisible()
    expect(await asksBeforeLeaving(page)).toBe(true)
    await accept(page)
    await press(page, 's')
    await expect.poll(async () => (await received(page)).length).toBe(1)
    const [saved] = await received(page)
    expect(saved!.kind).toBe('document')
    expect(saved!.name).toMatch(new RegExp(`\\.${name.split('.')[1]}$`))
    const texts = Object.values(unzipSync(saved!.bytes)).map((bytes) => strFromU8(bytes))
    expect(texts.some((text) => text.includes('begun'))).toBe(true)
    expect(downloads).toEqual([])
  })

  test(`${editor}: a file that cannot be opened is reported, and nothing takes its place`, async ({
    page,
    baseURL,
  }) => {
    await visit(page)
    const frame = await embed(page, baseURL!, editor, { name, bytes: Buffer.from('not a zip') })
    expect(await outcome(page)).toMatch(/^damaged: ./)
    await expect(frame.locator('.co-dialog')).toContainText(/damaged/)
    await press(page, 's')
    await page.keyboard.press('Escape')
    await expect(frame.locator('.co-dialog')).toBeVisible()
    expect(await received(page)).toEqual([])
  })

  test(`${editor}: the document stays the one the application gave`, async ({ page, baseURL }) => {
    await visit(page)
    const frame = await embed(page, baseURL!, editor, { name, bytes: file })
    expect(await outcome(page)).toBe('opened')
    await ready(frame).click()
    let choosers = 0
    page.on('filechooser', () => void choosers++)
    await press(page, 'o')
    await frame.getByRole('button', { name: 'Menu', exact: true }).click()
    const menu = frame.getByRole('menu')
    await menu.last().getByRole('menuitem', { name: 'File', exact: true }).click()
    const entries = await menu.last().getByRole('menuitem').allInnerTexts()
    expect(entries.join()).toMatch(/Save/)
    expect(entries.filter((entry) => /^(New|Open)/.test(entry))).toEqual([])
    expect(choosers).toBe(0)
  })
}

for (const name of ['notes.pdf', 'docx'])
  test(`${name}: a file of another kind is refused`, async ({ page, baseURL }) => {
    await visit(page)
    await embed(page, baseURL!, 'word', { name, bytes: Buffer.from('%PDF') })
    expect(await outcome(page)).toMatch(/^unsupported-type: ./)
  })

test('powerpoint: a presentation without slides is reported', async ({ page, baseURL }) => {
  const PRESENTATION = 'ppt/presentation.xml'
  const parts = unzipSync(sample('plan.pptx'))
  const presentation = strFromU8(parts[PRESENTATION]!).replace(/<p:sldId [^>]*>/g, '')
  const bytes = Buffer.from(zipSync({ ...parts, [PRESENTATION]: strToU8(presentation) }))
  await visit(page)
  await embed(page, baseURL!, 'powerpoint', { name: 'empty.pptx', bytes })
  expect(await outcome(page)).toMatch(/^damaged: ./)
})

test('word: nothing in the window leads to another document', async ({ page, baseURL }) => {
  await visit(page)
  const { name, file, ready } = EDITORS.word
  const frame = await embed(page, baseURL!, 'word', { name, bytes: file })
  expect(await outcome(page)).toBe('opened')
  await ready(frame).click()
  await page.keyboard.press('Shift+ControlOrMeta+p')
  await frame.getByRole('button', { name: 'View', exact: true }).click()
  await expect(frame.locator('button', { hasText: /^Page Width$/ })).toBeVisible()
  await expect(frame.locator('button', { hasText: /^New Tab$/ })).toBeHidden()
})

test('word: a setting that changes while the application stores the file is kept', async ({
  page,
  baseURL,
}) => {
  await visit(page)
  const { name, file, type } = EDITORS.word
  const frame = await embed(page, baseURL!, 'word', { name, bytes: file })
  expect(await outcome(page)).toBe('opened')
  await type(page, frame, 'typed ')
  const asked = untilAskedToStoreWithoutAnswering(page)
  await press(page, 's')
  await asked
  await frame.getByRole('button', { name: 'Review', exact: true }).click()
  await frame
    .locator('button.rb-big', { hasText: /^Track Changes$/ })
    .first()
    .click()
  await page.evaluate(() => window.finishStoring())
  await expect.poll(async () => (await received(page)).length).toBe(1)
  await expect(frame.getByText(/Saved$/).first()).toBeVisible()
  expect(await asksBeforeLeaving(page)).toBe(true)

  await accept(page)
  await press(page, 's')
  await expect.poll(async () => (await received(page)).length).toBe(2)
  await expect.poll(() => asksBeforeLeaving(page)).toBe(false)
  const settings = (await received(page)).map(({ bytes }) =>
    strFromU8(unzipSync(bytes)['word/settings.xml']!).includes('<w:trackRevisions'),
  )
  expect(settings).toEqual([false, true])
})

const spreadsheetWithPassword = zipSync({
  mimetype: strToU8('application/vnd.oasis.opendocument.spreadsheet'),
  'content.xml': strToU8('locked'),
  'META-INF/manifest.xml': strToU8(
    `<manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0">
      <manifest:file-entry manifest:full-path="content.xml"><manifest:encryption-data/></manifest:file-entry>
    </manifest:manifest>`,
  ),
})
for (const [editor, name, bytes] of [
  ['powerpoint', 'plan.pptx', encryptOoxml(sample('plan.pptx'), 'secret')],
  ['excel', 'sales.ods', spreadsheetWithPassword],
] as const)
  test(`${editor}: ${name} with a password is reported`, async ({ page, baseURL }) => {
    await visit(page)
    const frame = await embed(page, baseURL!, editor, { name, bytes: Buffer.from(bytes) })
    if (name.endsWith('.ods')) await frame.getByRole('button', { name: 'Convert and open' }).click()
    expect(await outcome(page)).toMatch(/^password-protected: ./)
  })

for (const editor of ['word', 'excel', 'pdf'] as const)
  test(`${editor}: closing the question for the password is reported`, async ({
    page,
    baseURL,
  }) => {
    await visit(page)
    const { name, bytes } =
      editor === 'pdf'
        ? { name: 'form.pdf', bytes: sample('form-locked.pdf') }
        : {
            name: EDITORS[editor].name,
            bytes: Buffer.from(encryptOoxml(EDITORS[editor].file, 'secret')),
          }
    const frame = await embed(page, baseURL!, editor, { name, bytes })
    await frame.getByRole('button', { name: 'Cancel', exact: true }).click()
    expect(await outcome(page)).toMatch(/^canceled: ./)
  })

test('an address without an editor is reported', async ({ page, baseURL }) => {
  await visit(page)
  await embed(page, `${baseURL}/nowhere/`, 'word', 'new')
  expect(await outcome(page)).toMatch(/^no-editor: ./)
})

test('Excel: a workbook that is saved in two steps is stored once, or not at all', async ({
  page,
  baseURL,
}) => {
  const BOOK = 'xl/workbook.xml'
  const parts = unzipSync(sample('sales.xlsx'))
  const book = strFromU8(parts[BOOK]!).replace(
    '</definedNames>',
    `<definedName name="Branches">'매출'!$B$2:$B$37</definedName></definedNames>`,
  )
  const bytes = Buffer.from(zipSync({ ...parts, [BOOK]: strToU8(book) }))
  await page.addInitScript(() => Object.assign(window, { __genofficeDebugHooks: true }))
  await visit(page)
  const frame = await embed(page, baseURL!, 'excel', { name: 'sales.xlsx', bytes })
  expect(await outcome(page)).toBe('opened')
  await expect(frame.getByText(/fully loaded|loaded/i).first()).toBeVisible({ timeout: 30_000 })
  await innerFrame(page).evaluate(() => {
    const { univerAPI } = (window as unknown as { __genofficeDebug: { univerAPI: any } })
      .__genofficeDebug
    univerAPI.getActiveWorkbook().getActiveSheet().insertRowsBefore(4, 1)
  })
  await refuseWith(page, 'The shelf is full')
  await press(page, 's')
  await expect(frame.getByText('The shelf is full').first()).toBeVisible()
  expect(await asksBeforeLeaving(page)).toBe(true)
  await expect(frame.getByRole('button', { name: /^Save ?\(/ })).toBeEnabled()
  expect(await received(page)).toEqual([])

  await accept(page)
  await press(page, 's')
  await expect.poll(async () => (await received(page)).length).toBe(1)
  await expect.poll(() => asksBeforeLeaving(page)).toBe(false)
  const [saved] = await received(page)
  expect(strFromU8(unzipSync(saved!.bytes)[BOOK]!)).toMatch(
    /name="Branches"[^>]*>'?매출'?!\$B\$2:\$B\$38</,
  )
})

test('Excel: an export beside a save that is waiting does not pass for the document', async ({
  page,
  baseURL,
}) => {
  await visit(page)
  const { name, file, type } = EDITORS.excel
  const frame = await embed(page, baseURL!, 'excel', { name, bytes: file })
  expect(await outcome(page)).toBe('opened')
  await expect(frame.getByText(/loaded/i).first()).toBeVisible({ timeout: 30_000 })
  await type(page, frame, 'typed')
  const asked = untilAskedToStoreWithoutAnswering(page)
  await press(page, 's')
  await asked
  await frame.getByRole('button', { name: 'Menu', exact: true }).click()
  const menu = frame.getByRole('menu')
  await menu.last().getByRole('menuitem', { name: 'File', exact: true }).click()
  await menu.last().getByRole('menuitem', { name: /CSV/ }).click()
  await frame.getByRole('button', { name: 'Continue as CSV' }).click()
  await page.evaluate(() => window.finishStoring())
  await frame.locator('.co-dialog button.primary').click()
  await expect.poll(async () => (await received(page)).length).toBe(2)
  const kinds = (await received(page)).map(({ kind, name }) => `${kind} ${name}`).sort()
  expect(kinds).toEqual(['document sales.xlsx', expect.stringMatching(/^export .*\.csv$/)])
})

test.describe('only the page around the editor, and only from a listed site', () => {
  const { name, file } = EDITORS.excel
  const notAnOrigin = (entry: unknown) =>
    `embed-sites.json: ${JSON.stringify(entry)} is not like https://example.com`

  for (const [title, sites] of [
    ['a site that is not on the list', { sites: ['https://example.com'] }],
    ['a site that only a wildcard would cover', { sites: ['*'] }],
    ['a list without sites', {}],
  ] as const)
    test(`${title} is refused`, async ({ page, baseURL }) => {
      await visit(page, sites)
      const frame = await embed(page, baseURL!, 'excel', { name, bytes: file })
      expect(await outcome(page)).toMatch(/^site-not-allowed: ./)
      await expect(frame.locator('.co-dialog')).toBeVisible()
      await expect(frame.locator('canvas')).toHaveCount(0)
    })

  test('entries that are no origin allow nothing, and leave the others in force', async ({
    page,
    baseURL,
  }) => {
    const [{ origin }, mistakes] = [new URL(await site), ['my-app://app', '*', 'null', 7]]
    const named: string[] = []
    page.on('console', (message) => {
      if (message.text().startsWith('embed-sites.json')) named.push(message.text())
    })

    await visit(page, { sites: [...mistakes, `${origin}/page`] })
    await embed(page, baseURL!, 'excel', { name, bytes: file })
    expect(await outcome(page)).toMatch(/^site-not-allowed: ./)
    expect(named).toEqual([...mistakes, `${origin}/page`].map(notAnOrigin))

    named.length = 0
    await visit(page, { sites: [...mistakes, origin] })
    await embed(page, baseURL!, 'excel', { name, bytes: file })
    expect(await outcome(page)).toBe('opened')
    expect(named).toEqual(mistakes.map(notAnOrigin))
  })

  test('a page without an origin is refused, whatever the list says', async ({ page, baseURL }) => {
    await visit(page, { sites: ['null', 'my-app://app', '*'] })
    const answer = await page.evaluate(
      (from) =>
        new Promise((resolve) => {
          const stranger = document.createElement('iframe')
          stranger.src = `data:text/html,${encodeURIComponent(`
            <iframe src="${from}/sheets.html?embed=1"></iframe>
            <script>
              onmessage = ({ data, source }) => {
                if (data.type !== 'clara-office:hello') return parent.postMessage(data, '*')
                const connect = { type: 'clara-office:connect', version: 1, document: 'new' }
                source.postMessage(connect, '*', [new MessageChannel().port2])
              }
            </script>`)}`
          window.addEventListener('message', ({ data, origin }) => resolve({ ...data, origin }))
          document.body.append(stranger)
        }),
      baseURL!,
    )
    expect(answer).toMatchObject({
      type: 'clara-office:refused',
      code: 'site-not-allowed',
      origin: 'null',
    })
  })

  test('another frame of the same page is not heard', async ({ page, baseURL }) => {
    await visit(page)
    const heard = await page.evaluate(
      (from) =>
        new Promise<string>((resolve) => {
          const connect = { type: 'clara-office:connect', version: 1, document: 'new' }
          const host = document.querySelector('#editor')!
          const stranger = document.createElement('iframe')
          stranger.style.cssText = 'position: absolute; width: 0; height: 0; border: 0'
          stranger.srcdoc = `<script>
            onmessage = ({ data }) => {
              parent.frames[1].postMessage(data, '*', [new MessageChannel().port2])
              parent.postMessage('the stranger spoke', '*')
            }
          </script>`
          const editor = document.createElement('iframe')
          editor.style.cssText = 'width: 100%; height: 100%; border: 0'
          editor.src = `${from}/sheets.html?embed=1`
          addEventListener('message', ({ data }) => {
            if (data.type === 'clara-office:hello')
              stranger.contentWindow!.postMessage(connect, '*')
            if (data !== 'the stranger spoke') return
            const { port1, port2 } = new MessageChannel()
            port1.onmessage = ({ data }) => resolve(data.type)
            editor.contentWindow!.postMessage(connect, from, [port2])
          })
          stranger.onload = () => host.append(editor)
          host.append(stranger)
        }),
      baseURL!,
    )
    expect(heard).toBe('opened')
  })

  test('an editor that nothing embeds says so', async ({ page }) => {
    await page.goto('/slides.html?embed=1')
    await expect(page.locator('.co-dialog')).toBeVisible()
  })

  test('another version of the contract is refused', async ({ page, baseURL }) => {
    await visit(page)
    const answer = await page.evaluate(
      (from) =>
        new Promise((resolve) => {
          const editor = document.createElement('iframe')
          editor.src = `${from}/docs.html?embed=2`
          addEventListener('message', ({ data }) => {
            if (data.type === 'clara-office:refused') return resolve(data.code)
            const { port2 } = new MessageChannel()
            editor.contentWindow!.postMessage(
              { type: 'clara-office:connect', version: 2, document: 'new' },
              from,
              [port2],
            )
          })
          document.body.append(editor)
        }),
      baseURL!,
    )
    expect(answer).toBe('version-not-supported')
  })
})
