import { expect, test, type Page } from '@playwright/test'
import { open, pretendToBeOn, sendMenuCommand } from './editor'

const body = (page: Page) => page.locator('.ProseMirror.doc-page')
const paragraph = (page: Page) => body(page).locator('p', { hasText: '서부센터는 4월에 지게차' })
const zoom = (page: Page) => page.locator('.zoom-value')
const printDialog = (page: Page) => page.locator('.print-dialog')
const shortcutSheet = (page: Page) => page.getByRole('dialog', { name: '키보드 바로 가기' })

async function openReport(page: Page) {
  const problems = await open(page, 'docs', 'report.docx')
  await expect(page.locator('.status-page')).toContainText('/4', { timeout: 30_000 })
  await paragraph(page).click()
  return problems
}

const MODIFIER = { Alt: 1, Control: 2, Meta: 4, Shift: 8 }
async function press(page: Page, held: (keyof typeof MODIFIER)[], key: string, code: string) {
  const keyboard = await page.context().newCDPSession(page)
  const modifiers = held.reduce((sum, name) => sum + MODIFIER[name], 0)
  for (const type of ['rawKeyDown', 'keyUp'] as const)
    await keyboard.send('Input.dispatchKeyEvent', { type, modifiers, key, code })
  await keyboard.detach()
}

async function waitForTheMenu(page: Page) {
  const before = await zoom(page).textContent()
  await page.keyboard.press('ControlOrMeta+Equal')
  await expect(zoom(page)).not.toHaveText(before!)
}

for (const [platform, command] of [
  ['MacIntel', 'Meta'],
  ['Win32', 'Control'],
] as const)
  for (const [layout, p] of [
    ['a Latin', 'p'],
    ['a Korean', 'ㅔ'],
  ] as const)
    test(`Word: Print, the zoom and the shortcut list run from ${layout} keyboard on ${platform}`, async ({
      page,
    }) => {
      await pretendToBeOn(page, platform)
      const problems = await openReport(page)
      await expect(zoom(page)).toHaveText('100%')
      await press(page, [command], '=', 'Equal')
      await expect(zoom(page)).toHaveText('110%')
      await press(page, [command], '=', 'Equal')
      await expect(zoom(page)).toHaveText('120%')
      await press(page, [command], '-', 'Minus')
      await expect(zoom(page)).toHaveText('110%')
      await press(page, [command], '0', 'Digit0')
      await expect(zoom(page)).toHaveText('100%')

      await press(page, [command], '/', 'Slash')
      await expect(shortcutSheet(page)).toBeVisible()
      await page.keyboard.press('Escape')
      await expect(shortcutSheet(page)).toHaveCount(0)

      await press(page, [command], p, 'KeyP')
      await expect(printDialog(page)).toBeVisible()
      expect(problems).toEqual([])
    })

test('Word: a key the editor uses does not run the menu as well', async ({ page }) => {
  await openReport(page)
  const bold = paragraph(page).locator('strong')
  await paragraph(page).click({ clickCount: 3 })
  await page.keyboard.press('ControlOrMeta+b')
  await waitForTheMenu(page)
  await expect(bold).not.toHaveCount(0)
  await page.keyboard.press('ControlOrMeta+i')
  await page.keyboard.press('ControlOrMeta+z')
  await waitForTheMenu(page)
  await expect(paragraph(page).locator('em')).toHaveCount(0)
  await expect(bold).not.toHaveCount(0)
})

test('Word: a text field keeps its own undo', async ({ page }) => {
  await openReport(page)
  await page.keyboard.type('새 글')
  await sendMenuCommand(page, 'find')
  const field = page.locator('.find-panel input').first()
  await field.pressSequentially('abc')
  await page.keyboard.press('ControlOrMeta+z')
  await expect(field).not.toHaveValue('abc')
  await expect(field).toBeFocused()
  await waitForTheMenu(page)
  await expect(paragraph(page)).toContainText('새 글')
})

test('Word: a dialog that stops every key still leaves the menu its keys', async ({ page }) => {
  await openReport(page)
  await sendMenuCommand(page, 'autocorrect-options')
  await page.locator('.modal-backdrop input').first().focus()
  await page.keyboard.press('ControlOrMeta+p')
  await expect(printDialog(page)).toBeVisible()
})

test('Word: the key of a greyed entry does nothing, in the browser either', async ({ page }) => {
  await openReport(page)
  const pressed = await page.evaluateHandle(() => {
    const events: KeyboardEvent[] = []
    addEventListener('keydown', (event) => events.push(event))
    return events
  })
  const before = await body(page).textContent()
  await page.keyboard.press('ControlOrMeta+y')
  await page.keyboard.press('ControlOrMeta+Equal')
  await expect(zoom(page)).toHaveText('110%')
  expect(
    await pressed.evaluate((events) =>
      events.filter(({ key }) => key === 'y').map(({ defaultPrevented }) => defaultPrevented),
    ),
  ).toEqual([true])
  await page.keyboard.press('ControlOrMeta+0')
  await expect(zoom(page)).toHaveText('100%')
  expect(await body(page).textContent()).toBe(before)
  await expect(page.getByRole('button', { name: /^실행 취소/ })).toBeDisabled()
})

for (const [platform, taken, free] of [
  ['MacIntel', ['⌘N', '⌘W', '⌘T', '⇧⌘W', '⌃Tab', '⌃PageUp'], '⌃N'],
  ['Win32', ['Ctrl+N', 'Ctrl+W', 'Ctrl+T', 'Ctrl+Shift+N'], 'Ctrl+P'],
] as const)
  test(`Word: no list on ${platform} shows a key the browser keeps for itself`, async ({
    page,
  }) => {
    await pretendToBeOn(page, platform)
    await openReport(page)
    await page.getByRole('button', { name: '메뉴', exact: true }).click()
    await page.getByRole('menuitem', { name: '파일', exact: true }).click()
    const entries = page.getByRole('menu').last().getByRole('menuitem')
    await expect(entries.filter({ hasText: '인쇄' })).toHaveAttribute('aria-keyshortcuts', /P$/)
    await expect(entries.filter({ hasText: /^새/ }).first()).not.toHaveAttribute(
      'aria-keyshortcuts',
    )
    await page.keyboard.press('Escape')

    await sendMenuCommand(page, 'shortcuts')
    await expect(shortcutSheet(page)).toBeVisible()
    const listed = (await shortcutSheet(page).locator('.sc-keys').allTextContents()).flatMap(
      (keys) => keys.split(' / '),
    )
    expect(listed).toContain(free)
    expect(listed).not.toContain('')
    expect(listed.filter((keys) => (taken as readonly string[]).includes(keys))).toEqual([])
    await page.keyboard.press('Escape')

    await sendMenuCommand(page, 'tools-customize-keyboard')
    const keysOfNew = page.locator('[data-command=new] kbd')
    await expect(keysOfNew).toHaveCount(1)
    await expect(keysOfNew).not.toContainText(taken[0])
    await expect(page.locator('[data-command=print] kbd')).not.toBeEmpty()
  })
