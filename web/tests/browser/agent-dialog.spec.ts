import { once } from 'node:events'
import { createServer, type AddressInfo } from 'node:net'
import { expect, type Page } from '@playwright/test'
import type { EditorName } from '../../embed/embed'
import { NAMES } from './application'
import {
  agentDialog,
  askToConnectInAnyLanguage,
  connect,
  connectedButton,
  giveCode,
} from './connected-agent'
import { EDITORS, openIn, read, test } from './connected-editors'
import { open, sample } from './editor'
import { choose } from './menu'

const SELECT: Record<EditorName, (page: Page) => Promise<unknown>> = {
  word: (page) => page.locator('.doc-page p', { hasText: '작성 윤가온' }).click(),
  excel: async () => {},
  powerpoint: (page) =>
    page
      .locator('canvas')
      .last()
      .click({ position: { x: 486, y: 300 } }),
}
const CUT_AND_PASTE = ['ControlOrMeta+x', 'ControlOrMeta+v']
const KEYS = ['Delete', 'Backspace', 'x', 'Tab', 'Delete', 'ControlOrMeta+d', ...CUT_AND_PASTE]

for (const name of NAMES)
  test(`${name}: keys pressed in the dialog do not reach the document behind it`, async ({
    page,
    context,
    agent,
  }) => {
    const editor = EDITORS[name]
    await context.grantPermissions(['clipboard-read', 'clipboard-write'])
    await openIn(page, editor)
    await page.evaluate(() => navigator.clipboard.writeText('from the clipboard'))
    await SELECT[name](page)
    const document = await connect(page, agent)
    const before = await read(agent, document, editor)
    await connectedButton(page).click()
    for (const key of KEYS) await page.keyboard.press(key)
    await agentDialog(page).getByText('이 탭의 문서를 읽고').click()
    for (const key of KEYS) await page.keyboard.press(key)
    await expect(agentDialog(page)).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(agentDialog(page)).toHaveCount(0)
    expect(await read(agent, document, editor)).toBe(before)
  })

test('word: Escape closes the dialog and leaves Focus as it is', async ({ page }) => {
  await openIn(page, EDITORS.word)
  await choose(page, '보기', '포커스')
  await askToConnectInAnyLanguage(page, 'docs')
  await expect(agentDialog(page)).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(agentDialog(page)).toHaveCount(0)
  await expect(page.locator('.app.focus-mode')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.locator('.app.focus-mode')).toHaveCount(0)
})

test('the person copies the command, and types, corrects, pastes and sends the code with the keyboard', async ({
  page,
  context,
  agent,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await openIn(page, EDITORS.excel)
  await choose(page, '도움말', '에이전트 연결…')
  const code = agentDialog(page).getByRole('textbox', { name: '연결 코드' })
  await expect(code).toBeFocused()
  await page.keyboard.type('abc')
  await page.keyboard.press('Backspace')
  await expect(code).toHaveValue('ab')

  const command = agentDialog(page).locator('code')
  await command.click()
  await page.keyboard.press('ControlOrMeta+c')
  await code.click()
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.press('ControlOrMeta+v')
  await expect(code).toHaveValue((await command.textContent())!)

  await page.keyboard.press('Tab')
  await expect(agentDialog(page).getByRole('button', { name: '취소' })).toBeFocused()
  await page.keyboard.press('Shift+Tab')
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type(await agent.code())
  await page.keyboard.press('Enter')
  await expect(connectedButton(page)).toBeVisible()
})

test('the dialog is gone when the page that was connecting is left and comes back', async ({
  page,
}) => {
  const silent = createServer(() => {}).listen(0, '127.0.0.1')
  await once(silent, 'listening')
  await openIn(page, EDITORS.word)
  await giveCode(page, `${(silent.address() as AddressInfo).port}-abcd-efgh-jkmn-pqrs-tvwx`)
  await expect(agentDialog(page)).toContainText('연결하는 중…')
  await page.evaluate(() => {
    dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true }))
    dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }))
  })
  await expect(agentDialog(page)).toHaveCount(0)
  silent.close()
})

test('the dialog is named after its heading, and reads code and command from left to right in every language', async ({
  page,
  agent,
}) => {
  await open(page, 'docs', 'report.docx', sample('report.docx'), '', 'ar')
  await EDITORS.word.isReady(page)
  await askToConnectInAnyLanguage(page, 'docs')
  const asking = page.getByRole('dialog', { name: 'Connect an agent' })
  await expect(asking).toHaveCSS('direction', 'rtl')
  await expect(asking.getByRole('textbox')).toHaveCSS('direction', 'ltr')
  await expect(asking.locator('code')).toHaveCSS('direction', 'ltr')
  await asking.getByRole('textbox').fill(await agent.code())
  await page.keyboard.press('Enter')
  await page.getByRole('button', { name: 'Agent connected' }).click()
  await expect(page.getByRole('dialog', { name: 'An agent is connected' })).toBeVisible()
})

test('excel: a picture pasted while a button of the dialog has the keyboard does not land in the sheet', async ({
  page,
  context,
  agent,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await openIn(page, EDITORS.excel)
  const document = await connect(page, agent)
  await page.evaluate(async () => {
    const canvas = Object.assign(window.document.createElement('canvas'), { width: 20, height: 20 })
    canvas.getContext('2d')!.fillRect(0, 0, 20, 20)
    const picture = new Promise<Blob>((resolve) => canvas.toBlob((blob) => resolve(blob!)))
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': picture })])
  })
  await connectedButton(page).click()
  await expect(agentDialog(page).getByRole('button', { name: '닫기' })).toBeFocused()
  await page.keyboard.press('ControlOrMeta+v')
  await page.keyboard.press('Escape')
  await expect(agentDialog(page)).toHaveCount(0)
  await expect(page.locator('#__editor___INTERNAL_EDITOR__DOCS_NORMAL')).toBeFocused()
  await page.keyboard.press('ControlOrMeta+v')
  const pictures = page.locator('.shape-editable')
  await expect(pictures).toHaveCount(1)
  await read(agent, document, EDITORS.excel)
  await expect(pictures).toHaveCount(1)
})
