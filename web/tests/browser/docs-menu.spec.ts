import { expect, test, type Page } from '@playwright/test'
import { DOCS_MENU, type MenuNode } from '../../../apps/docs/src/shared/menu-layout'
import { open, pretendToBeOn, sendMenuCommand } from './editor'
import {
  button,
  choose,
  everyEntryDoesSomething,
  item,
  lookWhenStill,
  menus,
  readMenu,
  type Situations,
} from './menu'

const body = (page: Page) => page.locator('.ProseMirror.doc-page')
const WORDS = '서부센터는 4월에 지게차'
const paragraph = (page: Page) => body(page).locator('p', { hasText: WORDS })
const textBeforeCaret = (page: Page) =>
  paragraph(page).evaluate((element) => {
    const range = document.createRange()
    range.setStart(element, 0)
    range.setEnd(getSelection()!.anchorNode!, getSelection()!.anchorOffset)
    return range.toString()
  })
const cell = (page: Page) => body(page).locator('td', { hasText: '차도윤' })
async function openReport(page: Page) {
  const problems = await open(page, 'docs', 'report.docx')
  page.on('console', (message) => {
    if (message.type() === 'error') problems.push(message.text())
  })
  await expect(page.locator('.status-page')).toContainText('/4', { timeout: 30_000 })
  await lookWhenStill(page)
  await paragraph(page).click()
  return problems
}

const SITUATIONS: Situations = {
  'a caret in text': async () => {},
  'a caret in the first row of a table': async (page) => {
    await body(page).locator('table').first().locator('th, td').first().click()
    await expect(page.locator('.ribbon-tab[data-tab=tableLayout]')).toBeVisible()
  },
  'selected cells': async (page) => {
    await cell(page).click()
    await sendMenuCommand(page, 'table-select-row')
  },
  'selected text in the web layout': async (page) => {
    await sendMenuCommand(page, 'view-web-layout')
    await paragraph(page).click({ clickCount: 3 })
  },
  'typed text on a zoomed page': async (page) => {
    await page.keyboard.type('새 글')
    await sendMenuCommand(page, 'zoom-in')
  },
  'bold text': async (page) => {
    await paragraph(page).click({ clickCount: 3 })
    await sendMenuCommand(page, 'bold')
  },
  'a chart': async (page) => {
    await sendMenuCommand(page, 'insert-chart', 'bar')
    const dialog = page.locator('.modal', { hasText: '차트 삽입' })
    await dialog.getByRole('button', { name: '삽입', exact: true }).click()
    await expect(dialog).toHaveCount(0)
  },
}

everyEntryDoesSomething('Word', openReport, SITUATIONS, 12)

const ABSENT = [
  ...['close', 'file-move', 'file-rename', 'name-with-ai', 'export-images'],
  ...['paste', 'paste-match-style', 'edit-links', 'toggle-ai', 'ai-proofread'],
  ...['tools-hide-grammar', 'tools-thesaurus', 'tools-translate-selection'],
  ...['tools-translate-document', 'tools-translation-language'],
  ...['window-head', 'view-arrange-all', 'view-merge-windows', 'window-tail'],
]
const ENTRIES_OF_SLOT: Record<string, number> = {
  'open-recent': 2,
  'extra-file-items': 0,
  'new-window': 1,
  'zoom-presets': 9,
  'dev-tools': 0,
}
function countEntriesInDocsMenu(preferencesInTools: number): number[] {
  const count = (nodes: readonly MenuNode[]): number =>
    nodes.reduce((sum, node) => {
      if (node === '---') return sum
      if (typeof node === 'object' && 'submenu' in node) return sum + count(node.items)
      const name = typeof node === 'string' ? node : 'cmd' in node ? node.cmd : null
      const slot = typeof node === 'object' && 'slot' in node ? node.slot : null
      if (ABSENT.includes(name ?? slot ?? '')) return sum
      if (slot === 'settings-off-mac') return sum + preferencesInTools
      return sum + (slot ? ENTRIES_OF_SLOT[slot]! : 1)
    }, 0)
  return DOCS_MENU.map(({ items }) => count(items))
}

const NOT_IN_A_BROWSER = /AI|동의어|번역|업데이트|GenOffice|Genspark/
for (const [platform, first, preferences, save] of [
  ['MacIntel', ['Clara Office'], 'Clara Office ▸ 기본 설정…', '⇧⌘S'],
  ['Win32', [], '도구 ▸ 기본 설정…', 'Ctrl+Shift+S'],
] as const)
  test(`Word: the menu has the layout of ${platform}, without what a browser cannot do`, async ({
    page,
  }) => {
    await pretendToBeOn(page, platform)
    const problems = await openReport(page)
    await button(page).click()
    await expect(menus(page).getByRole('menuitem')).toHaveText(
      [...first, '파일', '편집', '보기', '삽입', '서식', '도구', '표', '창', '도움말'].map(
        (label) => `${label}›`,
      ),
    )
    await item(page, '파일').click()
    await expect(item(page, '다른 이름으로 저장…')).toContainText(save)
    await page.keyboard.press('Escape')

    const names = (await readMenu(page)).map(({ name }) => name)
    expect(names).toContain(preferences)
    expect(names).toContain('도움말 ▸ Clara Office 정보')
    expect(names.filter((name) => NOT_IN_A_BROWSER.test(name))).toEqual([])
    const tops = ['파일', '편집', '보기', '삽입', '서식', '도구', '표', '창']
    expect(tops.map((top) => names.filter((name) => name.startsWith(`${top} ▸`)).length)).toEqual(
      countEntriesInDocsMenu(first.length ? 0 : 1),
    )
    expect(problems).toEqual([])
  })

test('Word: Open offers the documents that a browser can open', async ({ page }) => {
  await openReport(page)
  const chooser = page.waitForEvent('filechooser')
  await choose(page, '파일', '열기…')
  const accepted = await (await chooser).element().getAttribute('accept')
  expect(accepted).toBe('.docx,.odt,.ott,.doc,.dot,.dotx')
})

test('Word: the menu speaks the language of the interface', async ({ page }) => {
  await page.goto('/docs.html?lang=de')
  await page.getByRole('button', { name: 'Menu', exact: true }).click()
  await expect(menus(page)).toContainText('Datei')
  await expect(menus(page)).toContainText('Bearbeiten')
})

test('Word: the entries follow the document', async ({ page }) => {
  await openReport(page)
  const state = async () =>
    Object.fromEntries((await readMenu(page)).map(({ name, ...rest }) => [name, rest]))
  const before = await state()
  expect(before['편집 ▸ 실행 취소']).toMatchObject({ enabled: false })
  expect(before['편집 ▸ 복사']).toMatchObject({ enabled: false })
  expect(before['표 ▸ 표 속성…']).toMatchObject({ enabled: false })
  expect(before['보기 ▸ 인쇄 모양']).toMatchObject({ checked: true })
  expect(before['보기 ▸ 웹 모양']).toMatchObject({ checked: false })

  await page.keyboard.type('새 글')
  await cell(page).dblclick()
  await sendMenuCommand(page, 'view-web-layout')
  await expect(page.locator('.status-view-btn.on')).toHaveAccessibleName('웹 모양')
  const after = await state()
  expect(after['편집 ▸ 입력 실행 취소']).toMatchObject({ enabled: true })
  expect(after['편집 ▸ 복사']).toMatchObject({ enabled: true })
  expect(after['표 ▸ 표 속성…']).toMatchObject({ enabled: true })
  expect(after['보기 ▸ 인쇄 모양']).toMatchObject({ checked: false })
  expect(after['보기 ▸ 웹 모양']).toMatchObject({ checked: true })

  await sendMenuCommand(page, 'undo')
  await expect(page.getByRole('button', { name: /^입력 다시 실행/ })).toBeEnabled()
  expect((await state())['편집 ▸ 입력 다시 실행']).toMatchObject({ enabled: true })
})

test('Word: the menu works with the mouse alone', async ({ page }) => {
  await openReport(page)
  await paragraph(page).click({ clickCount: 3 })
  await button(page).click()
  await item(page, '편집').hover()
  await expect(menus(page)).toHaveCount(2)
  await menus(page).first().getByRole('menuitem', { name: '서식' }).hover()
  await expect(item(page, '굵게')).toBeVisible()
  await item(page, '굵게').click()
  await expect(menus(page)).toHaveCount(0)
  await expect(paragraph(page).locator('strong')).toContainText(WORDS)

  await button(page).click()
  await expect(menus(page)).toHaveCount(1)
  await button(page).click()
  await expect(menus(page)).toHaveCount(0)
  await button(page).click()
  await page.locator('.status-page').click()
  await expect(menus(page)).toHaveCount(0)
})

test('Word: the mouse alone leads into Focus and out of it', async ({ page }) => {
  await openReport(page)
  const toggleFocus = async () => {
    await button(page).click()
    await item(page, '보기').click()
    await item(page, '포커스').click()
  }
  await toggleFocus()
  await expect(page.locator('.ribbon-tab[data-tab=home]')).toBeHidden()
  await toggleFocus()
  await expect(page.locator('.ribbon-tab[data-tab=home]')).toBeVisible()
})

test('Word: the menu works with the keyboard alone, and Escape returns to the document', async ({
  page,
}) => {
  await openReport(page)
  const before = await textBeforeCaret(page)
  const press = async (...keys: string[]) => {
    for (const key of keys) await page.keyboard.press(key)
  }
  await page.keyboard.press('F10')
  await expect(menus(page).getByRole('menuitem').first()).toBeFocused()
  await press('End', 'ArrowUp', 'ArrowUp', 'ArrowRight', 'ArrowRight', 'ArrowLeft', 'Escape')
  await expect(menus(page)).toHaveCount(0)
  await expect(body(page)).toBeFocused()
  expect(await textBeforeCaret(page)).toBe(before)
  await page.keyboard.type('가나')
  await expect.poll(() => textBeforeCaret(page)).toBe(`${before}가나`)

  await page.keyboard.press('F10')
  await expect(menus(page)).toHaveCount(1)
  await press('End', 'ArrowRight')
  await expect(item(page, '키보드 바로 가기')).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('dialog', { name: '키보드 바로 가기' })).toBeVisible()
})

test('Word: Cut, Copy and Select All of the menu act on what has the focus', async ({
  page,
  context,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await openReport(page)
  const edit = async (name: string) => {
    await button(page).click()
    await item(page, '편집').click()
    await item(page, name).click()
    await expect(menus(page)).toHaveCount(0)
  }
  const clipboard = () => page.evaluate(() => navigator.clipboard.readText())
  await cell(page).dblclick()
  await edit('복사')
  await expect.poll(clipboard).toBe('차도윤')

  await sendMenuCommand(page, 'find')
  const field = page.locator('.find-panel input').first()
  await field.fill('찾을 말')
  await edit('모두 선택')
  await edit('잘라내기')
  await expect(field).toHaveValue('')
  await expect(field).toBeFocused()
  expect(await clipboard()).toBe('찾을 말')
  await expect(cell(page)).toHaveText('차도윤')
})

const EDITED_APART = {
  'a header': {
    start: (page: Page) => page.locator('.page-hf-header').first().dblclick(),
    editor: '.page-hf-header .page-hf-editor',
  },
  'a text box': {
    start: async (page: Page) => {
      const text = page.locator('.doc-textbox').getByText('핵심 지표')
      await text.dblclick()
      await expect(page.locator('.doc-content-editing')).toHaveCount(1)
      await text.click()
    },
    editor: '.doc-textbox-editor',
  },
}
for (const [place, { start, editor }] of Object.entries(EDITED_APART))
  test(`Word: the menu acts on ${place} that is being edited, and does not end that`, async ({
    page,
  }) => {
    await openReport(page)
    await start(page)
    const edited = page.locator(editor).first()
    await expect(edited).toBeFocused()
    await page.keyboard.type('XY')
    await expect(edited).toContainText('XY')
    await button(page).click({ position: { x: 2, y: 2 } })
    await expect(menus(page)).toHaveCount(1)
    await page.keyboard.press('Escape')
    await expect(edited).toBeFocused()

    for (const _ of 'XY') await page.keyboard.press('Shift+ArrowLeft')
    await button(page).click()
    await item(page, '편집').click()
    await item(page, '잘라내기').click()
    await expect(edited).not.toContainText('XY')
    await expect(edited).toBeFocused()
    await page.keyboard.type('Z')
    await expect(edited).toContainText('Z')
  })

test('Word: Hangul that is still being composed stays whole when the menu opens', async ({
  page,
}) => {
  await openReport(page)
  await page.keyboard.type('앞')
  const ime = await page.context().newCDPSession(page)
  for (const text of ['ㅎ', '하', '한'])
    await ime.send('Input.imeSetComposition', { text, selectionStart: 1, selectionEnd: 1 })
  await page.keyboard.press('F10')
  await expect(menus(page)).toHaveCount(1)
  await page.keyboard.press('Escape')
  await expect.poll(() => textBeforeCaret(page)).toMatch(/앞한$/)
  await page.keyboard.type('뒤')
  await expect(paragraph(page)).toContainText('앞한뒤')
})

test('Word: the open menu takes the keys that would reach the browser', async ({ page }) => {
  await openReport(page)
  const pressed = await page.evaluateHandle(() => {
    const events: KeyboardEvent[] = []
    addEventListener('keydown', (event) => events.push(event), true)
    return events
  })
  await page.keyboard.press('F10')
  await expect(menus(page)).toHaveCount(1)
  for (const key of ['ControlOrMeta+p', 'ControlOrMeta+f', 'x']) await page.keyboard.press(key)
  await expect(menus(page)).toHaveCount(1)
  await page.keyboard.press('F10')
  await expect(menus(page)).toHaveCount(0)
  expect(
    await pressed.evaluate((events) =>
      events.filter((event) => !event.defaultPrevented).map(({ key }) => key),
    ),
  ).toEqual([])
  await expect(paragraph(page)).not.toContainText('x')
  await expect(page.locator('.find-panel')).toHaveCount(0)
})

test('Word: F10 waits until a dialog is closed', async ({ page }) => {
  await openReport(page)
  await sendMenuCommand(page, 'word-count')
  const dialog = page.getByRole('dialog', { name: '단어 개수' })
  await expect(dialog).toBeVisible()
  await page.keyboard.press('F10')
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(menus(page)).toHaveCount(0)
  await page.keyboard.press('F10')
  await expect(menus(page)).toHaveCount(1)
})

test('Word: a screen reader hears a menu, its entries and their states', async ({ page }) => {
  await openReport(page)
  await expect(button(page)).toHaveAttribute('aria-haspopup', 'menu')
  await button(page).click()
  await expect(button(page)).toHaveAttribute('aria-expanded', 'true')
  await item(page, '편집').click()
  await expect(menus(page).last()).toMatchAriaSnapshot(`
    - menu "편집":
      - menuitem "실행 취소" [disabled]
      - menuitem "반복할 수 없음" [disabled]
      - separator
      - menuitem "잘라내기" [disabled]
      - menuitem "복사" [disabled]
  `)
  await menus(page).first().getByRole('menuitem', { name: '보기' }).click()
  await expect(menus(page).last()).toMatchAriaSnapshot(`
    - menu "보기":
      - menuitemcheckbox "인쇄 모양" [checked]
      - menuitemcheckbox "웹 모양"
  `)
  await expect(menus(page).first().getByRole('menuitem', { name: '보기' })).toHaveAttribute(
    'aria-expanded',
    'true',
  )
})
