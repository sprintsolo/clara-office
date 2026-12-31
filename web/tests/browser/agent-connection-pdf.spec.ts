import { expect, type Page } from '@playwright/test'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { embed, outcome, visit } from './application'
import { agentDialog, connect, connectedButton } from './connected-agent'
import { BY_AGENT, expectEnded, put, test } from './connected-editors'
import { collectDownloads, drop, open, sample } from './editor'
import { GUIDE, isReady, textOf } from './pdf'

const insertion = (document: string) => ({ document, page: 5, text: BY_AGENT, x: 100, y: 500 })
const passwordQuestion = (page: Page) => page.locator('.pwd-dialog, [role=dialog]')
const openGuide = async (page: Page) => {
  await open(page, 'pdf', GUIDE.name, GUIDE.bytes)
  await isReady(page)
}

test('an agent works on the PDF that the person connected', async ({ page, agent }) => {
  const elsewhere: string[] = []
  page.on('websocket', (socket) => elsewhere.push(new URL(socket.url()).hostname))
  const downloads = collectDownloads(page)
  await openGuide(page)
  expect(elsewhere).toEqual([])
  const document = await connect(page, agent)
  expect(new Set(elsewhere)).toEqual(new Set(['127.0.0.1']))
  expect(await agent.list()).toEqual([
    { document, editor: 'pdf', name: 'guide.pdf', visible: true },
  ])
  const text = await agent.ok('read_pages', { document, start: 1, end: 5 })
  expect(text).toContain('How we run the bakery')
  await agent.ok('goto_page', { document, page: 5 })
  await agent.ok('insert_text', insertion(document))
  await expect(page.getByText(BY_AGENT).first()).toBeInViewport()
  await agent.ok('undo_pdf', { document })
  await expect(page.getByText(BY_AGENT)).toHaveCount(0)

  await agent.ok('insert_text', insertion(document))
  await agent.ok('save_pdf', { document })
  await expect.poll(() => downloads.map(({ name }) => name)).toEqual(['guide.pdf'])
  expect(await textOf(await downloads[0]!.bytes, 5)).toContain(BY_AGENT)
  const wrong = await agent.call('read_document', { document })
  expect(wrong).toMatchObject({ refused: true })
  expect(wrong.text).toContain('is open in PDF')

  await connectedButton(page).click()
  await agentDialog(page).getByRole('button', { name: '연결 끄기' }).click()
  await expectEnded(page, agent, document)
})

test('an agent works on a PDF with a password after the person has entered it', async ({
  page,
  agent,
}) => {
  const downloads = collectDownloads(page)
  await open(page, 'pdf', 'form-locked.pdf')
  await expect(passwordQuestion(page)).toBeVisible({ timeout: 30_000 })
  await passwordQuestion(page).locator('input').fill('open')
  await page.keyboard.press('Enter')
  await isReady(page)
  const document = await connect(page, agent)
  expect(await agent.ok('list_form_fields', { document })).toContain('홍길동 Hong')
  const value = { name: 'name', value: 'Kim' }
  await agent.ok('apply_pdf_ops', { document, ops: [{ op: 'setFormValue', value }] })
  await expect(page.getByTitle('name', { exact: true })).toHaveValue('Kim')
  await agent.ok('save_pdf', { document })
  await expect.poll(() => downloads.length).toBe(1)
  const data = async () => new Uint8Array(await downloads[0]!.bytes)
  await expect(getDocument({ data: await data(), verbosity: 0 }).promise).rejects.toThrow(
    'No password given',
  )
  for (const password of ['open', 'owner']) {
    const pdf = await getDocument({ data: await data(), password, verbosity: 0 }).promise
    const fields = await (await pdf.getPage(1)).getAnnotations()
    expect(fields.map(({ fieldValue }) => fieldValue)).toContain('Kim')
  }
})

test('keys pressed in the dialog do not reach the PDF behind it, and the sign stays in view', async ({
  page,
  agent,
}) => {
  await openGuide(page)
  const document = await connect(page, agent)
  await agent.ok('insert_text', insertion(document))
  const seen = () => agent.ok('list_inserted_text', { document })
  const before = await seen()
  await connectedButton(page).click()
  for (const key of ['ControlOrMeta+z', 'Delete', 'Backspace']) await page.keyboard.press(key)
  await expect(agentDialog(page)).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(agentDialog(page)).toHaveCount(0)
  expect(await seen()).toBe(before)
  await page.keyboard.press('ControlOrMeta+z')
  await expect.poll(seen).not.toBe(before)
  await page.setViewportSize({ width: 700, height: 600 })
  await expect(connectedButton(page)).toBeInViewport({ ratio: 1 })
})

test('another PDF in the tab ends the connection', async ({ page, agent }) => {
  await openGuide(page)
  const first = await connect(page, agent)
  await drop(page, put('next.pdf', sample('contract.pdf')))
  await expectEnded(page, agent, first)
  await isReady(page)
  const second = await connect(page, agent)
  expect(await agent.list()).toMatchObject([{ document: second, name: 'next.pdf' }])
  expect(await agent.ok('get_pdf_overview', { document: second })).toContain('4 pages')
  const undone = await agent.call('undo_pdf', { document: second })
  expect(undone.text).toContain('there is no change of yours')
})

test('an embedded PDF editor offers no connection', async ({ page, baseURL }) => {
  await visit(page)
  const frame = await embed(page, baseURL!, 'pdf', GUIDE, { language: 'ko' })
  expect(await outcome(page)).toBe('opened')
  await isReady(frame)
  await frame.getByRole('button', { name: '메뉴', exact: true }).click()
  await frame.getByRole('menuitem', { name: '도움말', exact: true }).click()
  const help = frame.getByRole('menu').last()
  await expect(help).toContainText('내 설정 지우기…')
  await expect(help).not.toContainText('에이전트')
})
