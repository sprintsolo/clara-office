import { once } from 'node:events'
import type { IncomingMessage } from 'node:http'
import { chromium, expect, type Page } from '@playwright/test'
import { WebSocket, WebSocketServer } from 'ws'
import { EDITORS as EMBEDDED, embed, NAMES, outcome, visit } from './application'
import { agentDialog, connect, connectedButton, giveCode, startAgent } from './connected-agent'
import {
  BY_AGENT,
  change,
  EDITORS,
  expectEnded,
  openIn,
  put,
  read,
  test,
} from './connected-editors'
import {
  changedParts,
  collectDownloads,
  confirmHiding,
  drop,
  HIDE_FROM_AI,
  sample,
  sendMenuCommand,
  sendSlidesCommand,
} from './editor'

for (const name of NAMES) {
  const editor = EDITORS[name]

  test(`${name}: an agent works on the document that the person connected`, async ({
    page,
    agent,
  }) => {
    const downloads = collectDownloads(page)
    await openIn(page, editor)
    const document = await connect(page, agent)
    expect(await agent.list()).toEqual([
      { document, editor: name, name: editor.sample, visible: true },
    ])
    const before = await read(agent, document, editor)
    expect(before).toContain(editor.firstWords)
    await change(agent, document, editor, 'taken back')
    expect(await read(agent, document, editor)).toContain('taken back')
    await agent.ok(editor.undo, { document })
    expect(await read(agent, document, editor)).toBe(before)
    await editor.show(agent, document, page)

    await change(agent, document, editor, BY_AGENT)
    await agent.ok(editor.save, { document })
    await expect.poll(() => downloads.map((file) => file.name)).toEqual([editor.sample])
    const saved = changedParts(sample(editor.sample), await downloads[0]!.bytes)
    expect(saved.changed).toEqual(editor.changedParts)
    expect(saved.after(editor.changedParts.at(-1)!)).toContain(BY_AGENT)
  })

  test(`${name}: another document in the tab ends the connection, and a new one saves that document`, async ({
    page,
    agent,
  }) => {
    const downloads = collectDownloads(page)
    await openIn(page, editor)
    const first = await connect(page, agent)
    await drop(page, put(`next-${editor.sample}`, sample(editor.sample)))
    await expectEnded(page, agent, first)
    await editor.isReady(page)

    const second = await connect(page, agent)
    expect(second).not.toBe(first)
    expect(await agent.list()).toMatchObject([{ name: `next-${editor.sample}` }])
    await read(agent, second, editor)
    await change(agent, second, editor, BY_AGENT)
    await agent.ok(editor.save, { document: second })
    await expect.poll(() => downloads.map((file) => file.name)).toEqual([`next-${editor.sample}`])
    const saved = changedParts(sample(editor.sample), await downloads[0]!.bytes)
    expect(saved.changed).toEqual(editor.changedParts)
    expect(saved.after(editor.changedParts.at(-1)!)).toContain(BY_AGENT)
  })

  test(`${name}: an embedded editor offers no connection`, async ({ page, baseURL }) => {
    await visit(page)
    const { file, name: fileName, ready } = EMBEDDED[name]
    const frame = await embed(
      page,
      baseURL!,
      name,
      { name: fileName, bytes: file },
      { language: 'ko' },
    )
    expect(await outcome(page)).toBe('opened')
    await expect(ready(frame)).toBeVisible()
    await frame.getByRole('button', { name: '메뉴', exact: true }).click()
    await frame.getByRole('menuitem', { name: '도움말', exact: true }).click()
    const help = frame.getByRole('menu').last()
    await expect(help).toContainText('내 설정 지우기…')
    await expect(help).not.toContainText('에이전트')
  })

  test(`${name}: with the connection off nothing leaves the page, not even for a wrong code`, async ({
    page,
    baseURL,
    agent,
  }) => {
    const elsewhere: string[] = []
    const sockets: string[] = []
    page.on('request', (request) => {
      const { origin, protocol } = new URL(request.url())
      if (!['data:', 'blob:'].includes(protocol) && origin !== baseURL) elsewhere.push(origin)
    })
    page.on('websocket', (socket) => sockets.push(socket.url()))
    const cdp = await page.context().newCDPSession(page)
    await cdp.send('Network.enable')
    cdp.on('Network.webSocketCreated', ({ url }) => sockets.push(url))

    await openIn(page, editor)
    await giveCode(page, 'not a code')
    await expect(agentDialog(page).getByRole('alert')).toContainText('연결 코드 전체가 아닙니다')
    await agentDialog(page).getByRole('button', { name: '취소' }).click()
    await expect(agentDialog(page)).toHaveCount(0)
    expect({ elsewhere, sockets }).toEqual({ elsewhere: [], sockets: [] })

    await connect(page, agent)
    expect(elsewhere).toEqual([])
    expect(new Set(sockets)).toEqual(
      new Set([expect.stringMatching(/^ws:\/\/127\.0\.0\.1:\d+\/$/)]),
    )
    expect(sockets).toHaveLength(2)
  })
}

test('the person switches the connection off, and the same code does not bring it back', async ({
  page,
  agent,
}) => {
  await openIn(page, EDITORS.word)
  const code = await agent.code()
  await giveCode(page, code)
  await expect(connectedButton(page)).toBeVisible()
  const { document } = (await agent.list())[0]!

  await connectedButton(page).click()
  await expect(agentDialog(page)).toContainText('에이전트가 연결되어 있습니다')
  await agentDialog(page).getByRole('button', { name: '닫기' }).click()
  expect(await read(agent, document, EDITORS.word)).toContain(EDITORS.word.firstWords)

  await connectedButton(page).click()
  await agentDialog(page).getByRole('button', { name: '연결 끄기' }).click()
  await expect(agentDialog(page)).toHaveCount(0)
  await expectEnded(page, agent, document)

  await giveCode(page, code)
  await expect(agentDialog(page).getByRole('alert')).toContainText(
    '이 코드를 받은 에이전트가 없습니다',
  )
  await expect(connectedButton(page)).toHaveCount(0)
})

test('the connection ends with the tab, and with the page that the tab leaves', async ({
  page,
  agent,
}) => {
  await openIn(page, EDITORS.word)
  const left = await connect(page, agent)
  await page.goto('/embed-sites.json')
  await expect.poll(agent.list).toEqual([])
  await page.goBack()
  await EDITORS.word.isReady(page)
  await expectEnded(page, agent, left)

  await connect(page, agent)
  await page.close()
  await expect.poll(agent.list).toEqual([])
})

test('the page says that the connection is off when the agent ends', async ({ page, baseURL }) => {
  const agent = await startAgent(baseURL!)
  await openIn(page, EDITORS.word)
  await connect(page, agent)
  await agent.close()
  await expect(connectedButton(page)).toHaveCount(0)
})

test('of three open documents a command reaches the one that is named', async ({
  context,
  agent,
}) => {
  test.setTimeout(120_000)
  const ids: string[] = []
  const wanted = [
    ['word', 'report.docx'],
    ['word', 'draft.docx'],
    ['excel', 'sales.xlsx'],
  ] as const
  for (const [editor, name] of wanted) {
    const page = await context.newPage()
    await openIn(page, EDITORS[editor], name)
    ids.push(await connect(page, agent))
  }
  const listed = await agent.list()
  expect(listed.map(({ document, editor, name }) => [document, editor, name])).toEqual(
    wanted.map(([editor, name], index) => [ids[index], editor, name]),
  )
  const [report, draft, sales] = ids as [string, string, string]
  await read(agent, draft, EDITORS.word)
  await change(agent, draft, EDITORS.word, BY_AGENT)
  expect(await read(agent, draft, EDITORS.word)).toContain(BY_AGENT)
  expect(await read(agent, report, EDITORS.word)).not.toContain(BY_AGENT)
  const wrong = await agent.call('read_document', { document: sales })
  expect(wrong).toMatchObject({ refused: true })
  expect(wrong.text).toContain(`${sales} is open in Excel`)
})

for (const [name, template, askForTemplate] of [
  ['word', 'style.dotx', (page: Page) => sendMenuCommand(page, 'file-new-from-template')],
  ['powerpoint', 'style.potx', (page: Page) => sendSlidesCommand(page, 'new-from-template')],
] as const)
  test(`${name}: a document from a template ends the connection and has no name`, async ({
    page,
    agent,
  }) => {
    const editor = EDITORS[name]
    await openIn(page, editor)
    const first = await connect(page, agent)
    const path = put(template, sample(editor.sample))
    await askForTemplate(page)
    const picker = page.waitForEvent('filechooser')
    await page.locator('button[name=browse], .template-browse').click()
    await (await picker).setFiles(path)
    await expectEnded(page, agent, first)
    const document = await connect(page, agent)
    expect(await agent.list()).toEqual([{ document, editor: name, name: null, visible: true }])
    expect((await agent.call(editor.save, { document })).text).toContain('no name yet')
  })

test('Word: text that the person hides from AI does not reach a connected agent', async ({
  page,
  agent,
}) => {
  await openIn(page, EDITORS.word)
  const document = await connect(page, agent)
  await page.locator('.doc-page p', { hasText: '작성 윤가온' }).click({ clickCount: 3 })
  await page.locator('.doc-page p', { hasText: '작성 윤가온' }).click({ button: 'right' })
  await page.getByText(HIDE_FROM_AI, { exact: true }).click()
  await confirmHiding(page, 'author')
  const seen = await read(agent, document, EDITORS.word)
  expect(seen).toContain('{{author}}')
  expect(seen).not.toContain('작성 윤가온')
})

test('a page in the frame of another page offers no connection', async ({ page }) => {
  await page.goto('/embed-sites.json')
  await page.evaluate(() => {
    const frame = document.createElement('iframe')
    frame.src = '/docs.html?lang=ko'
    frame.style.cssText = 'position:fixed;inset:0;width:100%;height:100%'
    document.body.append(frame)
  })
  const frame = page.frameLocator('iframe')
  await frame.getByRole('button', { name: '메뉴', exact: true }).click({ timeout: 30_000 })
  await frame.getByRole('menuitem', { name: '도움말', exact: true }).click()
  const help = frame.getByRole('menu').last()
  await expect(help).toContainText('내 설정 지우기…')
  await expect(help).not.toContainText('에이전트')
})

test('the button is there in a narrow window', async ({ page, agent }) => {
  await openIn(page, EDITORS.word)
  await connect(page, agent)
  await page.setViewportSize({ width: 700, height: 600 })
  await expect(connectedButton(page)).toBeInViewport({ ratio: 1 })
})

/** Chrome asks a public site before it lets it reach this computer. A page on `localhost` counts as local otherwise. */
test.describe('on a public site', () => {
  async function onPublicSite(baseURL: string, run: (page: Page) => Promise<void>) {
    const { port } = new URL(baseURL)
    const spaces = ['127.0.0.1', '[::1]'].map((address) => `${address}:${port}=public`).join(',')
    const browser = await chromium.launch({
      ...(process.env.BROWSER_CHANNEL ? { channel: process.env.BROWSER_CHANNEL } : {}),
      args: [`--ip-address-space-overrides=${spaces}`],
    })
    try {
      await run(await browser.newPage({ baseURL }))
    } finally {
      await browser.close()
    }
  }

  test('without the permission the page explains it, and nothing connects', async ({ baseURL }) => {
    const server = new WebSocketServer({ port: 0, host: '127.0.0.1' })
    const reachedFrom: string[] = []
    server.on('connection', (_socket: WebSocket, { headers }: IncomingMessage) =>
      reachedFrom.push(headers.origin!),
    )
    await onPublicSite(baseURL!, async (page) => {
      await openIn(page, EDITORS.word)
      await giveCode(page, `${server.address().port}-abcd-efgh-jkmn-pqrs-tvwx`)
      await expect(agentDialog(page).getByRole('alert')).toContainText('‘기기에 있는 앱’을 허용')
      await expect(connectedButton(page)).toHaveCount(0)
    })
    const later = new WebSocket(`ws://127.0.0.1:${server.address().port}`, { origin: 'later' })
    await once(later, 'open')
    expect(reachedFrom).toEqual(['later'])
    later.terminate()
    server.close()
  })

  test('with the permission it connects', async ({ baseURL, agent }) => {
    await onPublicSite(baseURL!, async (page) => {
      const cdp = await page.context().newCDPSession(page)
      const { targetInfo } = await cdp.send('Target.getTargetInfo')
      await cdp.send('Browser.grantPermissions', {
        permissions: ['loopbackNetwork'] as never,
        origin: baseURL!,
        browserContextId: targetInfo.browserContextId!,
      })
      await openIn(page, EDITORS.word)
      const document = await connect(page, agent)
      expect(await read(agent, document, EDITORS.word)).toContain(EDITORS.word.firstWords)
    })
  })
})
