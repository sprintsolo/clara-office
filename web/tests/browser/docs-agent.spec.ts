import { readFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import {
  changedParts,
  compose,
  contents,
  open,
  runAgentCommand,
  sample,
  save,
  sendMenuCommand,
} from './editor'

const REPORT = 'report.docx'
const DOCUMENT = 'word/document.xml'
const PROPERTIES = 'docProps/core.xml'
const WORDS = '서부센터는 4월에 지게차'
const ADDED = '<p>에이전트가 넣은 문단</p>'
const PICTURE = `data:image/png;base64,${Buffer.from(unzipSync(sample(REPORT))['word/media/image1.png']!).toString('base64')}`

const body = (page: Page) => page.locator('.ProseMirror.doc-page')
const paragraph = (page: Page) => body(page).locator('p', { hasText: WORDS })
const pictures = (page: Page) => body(page).locator('img')
const paragraphsOf = (xml: string) => xml.split(/(?=<w:p[ >]|<w:sectPr>)/)
const refusal = (page: Page, command: string, payload?: object) =>
  runAgentCommand(page, command, payload).then(
    () => 'not refused',
    (error: Error) => error.message,
  )

function reportWithNestedTable() {
  const words = (text: string) => `<w:p><w:r><w:t>${text}</w:t></w:r></w:p>`
  const table = (cell: string) =>
    `<w:tbl><w:tblGrid><w:gridCol w:w="4000"/></w:tblGrid><w:tr><w:tc>${cell}</w:tc></w:tr></w:tbl>`
  const nested = table(words('바깥 칸') + table(words('안쪽 칸')) + words('뒤'))
  const parts = unzipSync(sample(REPORT))
  const document = strFromU8(parts[DOCUMENT]!).replace('<w:sectPr>', `${nested}$&`)
  return Buffer.from(zipSync({ ...parts, [DOCUMENT]: strToU8(document) }))
}

async function openReport(page: Page, file = sample(REPORT)) {
  const problems = await open(page, 'docs', REPORT, file)
  await expect(page.locator('.status-page')).toContainText(/\/\d/, { timeout: 30_000 })
  await runAgentCommand(page, 'read_document')
  return problems
}

async function saveAsAgent(page: Page, path: string, overwrite?: boolean) {
  const [download, answer] = await Promise.all([
    page.waitForEvent('download'),
    runAgentCommand(page, 'save_document', { path, overwrite }),
  ])
  return { name: download.suggestedFilename(), file: await contents(download), answer }
}

async function undoEverything(page: Page) {
  const undo = page.getByRole('button', { name: /실행 취소/ }).first()
  while (await undo.isEnabled()) await undo.click()
}

async function putCaretAtEndOfParagraph(page: Page) {
  await paragraph(page).click()
  await page.keyboard.press('End')
}

const DRIVEN: [command: string, payload: object][] = [
  ['read_document', {}],
  ['read_blocks', { startBlockIndex: 9, endBlockIndex: 10 }],
  ['insert_content', { html: ADDED, afterBlockIndex: 0 }],
  ['replace_blocks', { startBlockIndex: 4, endBlockIndex: 4, html: '<p>다시 쓴 문단</p>' }],
  ['apply_ops', { ops: [{ op: 'findReplace', find: '지게차 두 대', replace: '지게차 세 대' }] }],
  ['insert_picture', { url: PICTURE, afterBlockIndex: 5, width: 120 }],
  ['insert_picture_at_selection', { dataUrl: PICTURE }],
  ['save_document', { path: 'by-agent.docx' }],
]

test('Word: an agent runs every command, changes only what it names, and the user undoes it', async ({
  page,
}) => {
  const source = new URL('../../../apps/docs/src/shared/ipc.ts', import.meta.url)
  const [, commands] = /type McpEditorCommand =([^]*?)\n\n/.exec(readFileSync(source, 'utf8'))!
  expect(DRIVEN.map(([name]) => name).sort()).toEqual(
    [...commands!.matchAll(/'(\w+)'/g)].map(([, name]) => name).sort(),
  )

  const problems = await openReport(page)
  await body(page).locator('p').last().click()
  await page.keyboard.press('End')
  const download = page.waitForEvent('download')
  const answers: Record<string, unknown> = {}
  for (const [command, payload] of DRIVEN)
    answers[command] = await runAgentCommand(page, command, payload)

  expect(answers).toMatchObject({
    read_document: { text: expect.stringContaining('44 blocks') },
    read_blocks: { text: expect.stringMatching(new RegExp(`동부센터는[^]*${WORDS}`)) },
    save_document: { ok: true, path: 'by-agent.docx' },
  })
  const changes = changedParts(sample(REPORT), await contents(await download))
  const parts = Object.keys(unzipSync(sample(REPORT)))
  expect(changes.changed.filter((part) => parts.includes(part))).toEqual([
    PROPERTIES,
    'word/_rels/document.xml.rels',
    DOCUMENT,
  ])
  const [before, after] = [changes.before(DOCUMENT), changes.after(DOCUMENT)].map(paragraphsOf)
  const isNew = (text: string) => !before!.includes(text)
  const isGone = (text: string) => !after!.includes(text)
  expect(before!.filter(isGone)).toEqual([
    expect.stringContaining('상반기에는 네 개 물류센터에서'),
    expect.stringContaining(WORDS),
  ])
  expect(after!.filter(isNew)).toEqual([
    expect.stringContaining('에이전트가 넣은 문단'),
    expect.stringContaining('다시 쓴 문단'),
    expect.stringContaining('<w:drawing>'),
    expect.stringContaining('지게차 세 대'),
    expect.stringContaining('<w:drawing>'),
    '<w:p></w:p>',
  ])

  await undoEverything(page)
  expect(changedParts(sample(REPORT), await save(page)).changed).toEqual([])
  expect(problems).toEqual([])
})

test('Word: a file an agent saves arrives as a download, and an existing name needs overwrite', async ({
  page,
}) => {
  await openReport(page)
  await runAgentCommand(page, 'insert_content', {
    html: '<p>에이전트가 넣은 문단\ud83d</p>',
    afterBlockIndex: 0,
  })
  const refused = (path: string) => refusal(page, 'save_document', { path })

  expect(await refused(REPORT)).toContain(
    'file already exists: report.docx (pass overwrite:true to replace it)',
  )
  const { name, file, answer } = await saveAsAgent(page, 'new.docx')
  expect({ name, answer }).toEqual({ name: 'new.docx', answer: { ok: true, path: 'new.docx' } })
  expect(changedParts(sample(REPORT), file).after(DOCUMENT)).toContain('에이전트가 넣은 문단\ufffd')
  for (const path of ['new.docx', 'NEW.docx'])
    expect(await refused(path)).toContain('file already exists: new.docx')
  expect((await saveAsAgent(page, REPORT, true)).name).toBe(REPORT)

  for (const path of [
    'folder/new.docx',
    '/work/new.docx',
    '..\\new.docx',
    '..',
    '..docx',
    'new.pdf',
    '',
  ])
    expect(await refused(path)).toContain('takes a file name that ends in .docx')
})

test('Word: the name of a file the user picked is taken too', async ({ page }) => {
  await openReport(page)
  const chooser = page.waitForEvent('filechooser')
  await page.keyboard.press('ControlOrMeta+o')
  await (
    await chooser
  ).setFiles({ name: 'picked.docx', mimeType: '', buffer: sample('reviewed.docx') })
  await expect(body(page)).toContainText('이 계약은 갑이 을의 창고를')
  expect(await refusal(page, 'save_document', { path: 'picked.docx' })).toContain(
    'file already exists: picked.docx',
  )
  expect((await saveAsAgent(page, 'picked.docx', true)).name).toBe('picked.docx')
})

test('Word: a refused command changes nothing and says why', async ({ page }) => {
  const problems = await openReport(page)
  const original = await body(page).innerText()
  const reasons: [command: string, payload: object, reason: string][] = [
    ['insert_picture', { url: 'https://example.com/a.png' }, 'no picture from another site'],
    [
      'insert_picture_at_selection',
      { dataUrl: 'https://example.com/a.png' },
      'no picture from another site',
    ],
    ['insert_picture', { url: 'data:image/png;base64,AAAA' }, 'unsupported image format'],
    ['insert_content', { html: ADDED, afterBlockIndex: 900 }, 'valid: -1..43'],
    ['replace_blocks', { startBlockIndex: 9, endBlockIndex: 90, html: ADDED }, 'out of range'],
    ['apply_ops', { ops: [{ op: 'nothing' }] }, 'unknown op "nothing"'],
    ['nothing', {}, 'this editor has no command "nothing"; it has read_document'],
  ]
  for (const [command, payload, reason] of reasons)
    expect(await refusal(page, command, payload)).toContain(reason)
  expect(await body(page).innerText()).toBe(original)
  expect(problems).toEqual([])
})

test('Word: an agent does not write over text that it has not read', async ({ page }) => {
  await openReport(page)
  await putCaretAtEndOfParagraph(page)
  await page.keyboard.type('사람이 더한 말')
  const rewrite = { startBlockIndex: 10, endBlockIndex: 10, html: ADDED }
  expect(await refusal(page, 'replace_blocks', rewrite)).toContain('edited by the user')
  await expect(paragraph(page)).toContainText('사람이 더한 말')
  await runAgentCommand(page, 'read_document')
  await runAgentCommand(page, 'replace_blocks', rewrite)
  await expect(paragraph(page)).toHaveCount(0)
})

test('Word: an agent does not rewrite a document that it has not read', async ({ page }) => {
  await open(page, 'docs', REPORT)
  await expect(paragraph(page)).toBeVisible({ timeout: 30_000 })
  const rewrite = { startBlockIndex: 10, endBlockIndex: 10, html: ADDED }
  expect(await refusal(page, 'replace_blocks', rewrite)).toContain('read the document')
  await expect(paragraph(page)).toBeVisible()
})

test('Word: the user undoes the removal of a large picture after an agent saved', async ({
  page,
}) => {
  const parts = unzipSync(sample(REPORT))
  for (const name of Object.keys(parts).filter((part) => part.startsWith('word/media/')))
    parts[name] = Buffer.concat([parts[name]!, Buffer.alloc(500_000)])
  const file = Buffer.from(zipSync(parts))
  await openReport(page, file)
  const removal = { ops: [{ op: 'deleteBlocks', target: { blockIndexes: [13] } }] }
  for (const path of ['new.docx', REPORT]) {
    await runAgentCommand(page, 'read_document')
    await runAgentCommand(page, 'apply_ops', removal)
    const saved = await saveAsAgent(page, path, true)
    expect(Object.keys(unzipSync(saved.file))).not.toContain('word/media/image1.png')
    await undoEverything(page)
    await runAgentCommand(page, 'read_document')
    await runAgentCommand(page, 'insert_content', { html: ADDED, afterBlockIndex: 0 })
    const { changed } = changedParts(file, (await saveAsAgent(page, path, true)).file)
    expect(changed).toEqual([PROPERTIES, DOCUMENT])
    await undoEverything(page)
  }
})

test('Word: a document that nobody changed is not unsaved after an agent saved it', async ({
  page,
}) => {
  await openReport(page)
  const saveButton = page.getByRole('button', { name: /^저장 ?\(/ })
  await expect(saveButton).toBeDisabled()
  await saveAsAgent(page, 'copy.docx')
  await expect(page).toHaveTitle(/copy\.docx/)
  await expect(saveButton).toBeDisabled()
  await runAgentCommand(page, 'insert_content', { html: ADDED, afterBlockIndex: 0 })
  await expect(saveButton).toBeEnabled()
})

test('Word: a changed document is saved after an agent saved it, until the user undoes the change', async ({
  page,
}) => {
  await openReport(page)
  const saveButton = page.getByRole('button', { name: /^저장 ?\(/ })
  const asksBeforeLeaving = () =>
    page.evaluate(() => !dispatchEvent(new Event('beforeunload', { cancelable: true })))
  await runAgentCommand(page, 'insert_content', { html: ADDED, afterBlockIndex: 0 })
  await expect(saveButton).toBeEnabled()
  expect(await asksBeforeLeaving()).toBe(true)

  const { file } = await saveAsAgent(page, REPORT, true)
  expect(changedParts(sample(REPORT), file).after(DOCUMENT)).toContain('에이전트가 넣은 문단')
  await expect(page.locator('.status-msg')).toHaveText(/^\s*—\s*저장됨$/)
  await expect(saveButton).toBeDisabled()
  expect(await asksBeforeLeaving()).toBe(false)

  await undoEverything(page)
  await expect(saveButton).toBeEnabled()
  expect(await asksBeforeLeaving()).toBe(true)
  expect(changedParts(sample(REPORT), await save(page)).changed).toEqual([])
})

for (const [name, command, payload] of [
  ['text', 'insert_content', { html: ADDED, afterBlockIndex: 0 }],
  ['a picture', 'insert_picture', { url: PICTURE, afterBlockIndex: 0 }],
] as const)
  test(`Word: the user goes on typing while an agent inserts ${name}`, async ({ page }) => {
    await openReport(page)
    const before = await pictures(page).count()
    await putCaretAtEndOfParagraph(page)
    const cdp = await page.context().newCDPSession(page)
    const composing = (text: string) =>
      cdp.send('Input.imeSetComposition', { text, selectionStart: 1, selectionEnd: 1 })
    await page.keyboard.type('앞')
    await runAgentCommand(page, 'read_document')
    await runAgentCommand(page, command, payload)
    await page.keyboard.type('중')
    await composing('ㅎ')
    await runAgentCommand(page, 'read_document')
    await runAgentCommand(page, command, payload)
    await composing('하')
    await compose(page, [[['한'], '한']])
    await page.keyboard.type('뒤')

    await expect(paragraph(page)).toContainText(/앞중한뒤$/)
    await expect(pictures(page)).toHaveCount(before + (command === 'insert_picture' ? 2 : 0))
    const saved = paragraphsOf(changedParts(sample(REPORT), await save(page)).after(DOCUMENT))
    expect(saved[2]).toContain(command === 'insert_picture' ? '<w:drawing>' : '에이전트가')
  })

const FIELDS = {
  'a text box': async (page: Page) => {
    const words = page.locator('.doc-textbox').getByText('핵심 지표')
    await words.dblclick()
    await expect(page.locator('.doc-content-editing')).toHaveCount(1)
    await words.click()
    return page.locator('.doc-textbox-editor')
  },
  'a header': async (page: Page) => {
    await page.locator('.page-hf-header').first().dblclick()
    return page.locator('.page-hf-header .page-hf-editor')
  },
  'a table inside a table': async (page: Page) => {
    const cell = body(page).locator('td td')
    await cell.click()
    return cell
  },
}
for (const [name, enter] of Object.entries(FIELDS))
  test(`Word: an agent waits with rewriting and saving while the user types in ${name}`, async ({
    page,
  }) => {
    await openReport(page, reportWithNestedTable())
    const field = await enter(page)
    await expect(field).toBeFocused()
    await page.keyboard.press('End')
    await page.keyboard.type('사람이')
    await runAgentCommand(page, 'read_document')
    for (const [command, payload] of [
      ['replace_blocks', { startBlockIndex: 8, endBlockIndex: 8, html: ADDED }],
      ['apply_ops', { ops: [{ op: 'deleteBlocks', target: { blockIndexes: [8] } }] }],
      ['insert_picture_at_selection', { dataUrl: PICTURE }],
      ['save_document', { path: 'new.docx' }],
    ] as const)
      expect(await refusal(page, command, payload)).toContain('the user is typing')
    await runAgentCommand(page, 'insert_content', { html: ADDED, afterBlockIndex: 0 })
    await page.keyboard.type(' 친 말')
    await expect(field).toContainText('사람이 친 말')

    await body(page).locator('p').first().click()
    await saveAsAgent(page, 'new.docx')
    await expect(body(page)).toContainText('에이전트가 넣은 문단')
  })

test('Word: an agent does not rewrite while the user writes a comment', async ({ page }) => {
  await openReport(page)
  await paragraph(page).click({ clickCount: 3 })
  await sendMenuCommand(page, 'insert-comment')
  const comment = page.locator('.comment-compose textarea')
  await comment.fill('확인')
  const rewrite = { startBlockIndex: 10, endBlockIndex: 10, html: ADDED }
  expect(await refusal(page, 'replace_blocks', rewrite)).toContain('a new comment')
  await saveAsAgent(page, 'new.docx')
  await expect(comment).toHaveValue('확인')
  await expect(paragraph(page)).toBeVisible()
})

test('Word: an agent does not save or rewrite in the middle of a composed character', async ({
  page,
}) => {
  await openReport(page)
  await putCaretAtEndOfParagraph(page)
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Input.imeSetComposition', { text: '하', selectionStart: 1, selectionEnd: 1 })
  await runAgentCommand(page, 'read_document')
  const rewrite = { startBlockIndex: 10, endBlockIndex: 10, html: ADDED }
  expect(await refusal(page, 'replace_blocks', rewrite)).toContain('composing a character')
  expect(await refusal(page, 'save_document', { path: 'new.docx' })).toContain(
    'composing a character',
  )
  await compose(page, [[['한'], '한']])
  await expect(paragraph(page)).toContainText(/한$/)
})

test('Word: no other page and no other site reaches the agent commands', async ({
  page,
  context,
  baseURL,
}) => {
  const address = new URL(`/docs.html?lang=ko&file=/${REPORT}`, baseURL).href
  const outsiders = [new URL('/another-page', baseURL).href, 'http://127.0.0.1:9/another-site']
  await context.route(/\/another-/, (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: `<button onclick="editor = window.open('${address}')">open</button>`,
    }),
  )
  await context.route(
    (url) => url.pathname === `/${REPORT}`,
    (route) => route.fulfill({ body: sample(REPORT) }),
  )
  for (const outsider of outsiders) {
    await page.goto(outsider)
    const opened = context.waitForEvent('page')
    await page.getByRole('button').click()
    const editor = await opened
    await expect(editor.locator('.status-page')).toContainText(/\/\d/, { timeout: 30_000 })
    expect(await editor.evaluate(() => window.opener !== null)).toBe(true)

    const answers = await page.evaluateHandle((html) => {
      const { editor } = window as unknown as { editor: Window }
      const answers: unknown[] = []
      const command = { command: 'insert_content', payload: { html, afterBlockIndex: 0 } }
      const messages = [
        { type: 'agent', id: 1, ...command },
        { type: 'event', channel: 'docs:mcp-command', args: [{ requestId: '1', ...command }] },
      ]
      addEventListener('message', ({ data }) => answers.push(data))
      const names = ['agent', 'mcp', 'docs', 'clara-office', 'docs:mcp-command']
      const channels = names.map((name) => new BroadcastChannel(name))
      for (const channel of channels) channel.onmessage = ({ data }) => answers.push(data)
      for (const message of messages) {
        editor.postMessage(message, '*')
        for (const channel of channels) channel.postMessage(message)
      }
      return answers
    }, ADDED)
    const html = '<p>연결로 들어온 문단</p>'
    await runAgentCommand(editor, 'insert_content', { html, afterBlockIndex: 0 })
    await expect(body(editor)).toContainText('연결로 들어온 문단')
    await expect(body(editor)).not.toContainText('에이전트가 넣은 문단')
    expect(await answers.jsonValue()).toEqual([])
    await editor.close()
  }
})
