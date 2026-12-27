import { expect, test, type Page } from '@playwright/test'
import { MENU_LAYOUT, type MenuNode } from '../../../apps/slides/src/shared/menu-layout'
import { open, pretendToBeOn, sendSlidesCommand } from './editor'
import { everyEntryDoesSomething, lookWhenStill, readMenu, type Situations } from './menu'

const stage = (page: Page) => page.locator('canvas').last()
const TITLE = { x: 486, y: 300 }
const editor = (page: Page) => page.locator('.slide-text-editor')

async function openPlan(page: Page) {
  const problems = await open(page, 'slides', 'plan.pptx')
  await expect(page.locator('.thumb')).toHaveCount(3, { timeout: 30_000 })
  await lookWhenStill(page)
  return problems
}
const selectTitle = (page: Page) => stage(page).click({ position: TITLE })
async function selectPicture(page: Page) {
  await page.locator('.thumb').nth(1).click()
  await lookWhenStill(page)
  await stage(page).click({ position: { x: 642, y: 475 } })
}
async function selectAllObjects(page: Page) {
  await selectPicture(page)
  await page.keyboard.press('ControlOrMeta+a')
}

const SITUATIONS: Situations = {
  'all objects of a slide': selectAllObjects,
  'objects that are aligned to the slide': async (page) => {
    await selectAllObjects(page)
    await sendSlidesCommand(page, 'align-to-slide')
  },
  'text that is being edited': async (page) => {
    await stage(page).dblclick({ position: TITLE })
    await expect(editor(page)).toBeVisible()
    await page.keyboard.press('ControlOrMeta+a')
  },
  'a selected picture': selectPicture,
  'a copied title': async (page) => {
    await selectTitle(page)
    await page.keyboard.press('ControlOrMeta+c')
  },
  'an undone slide in a second section': async (page) => {
    await sendSlidesCommand(page, 'add-section')
    await sendSlidesCommand(page, 'new-slide')
    await expect(page.locator('.thumb')).toHaveCount(4)
    await sendSlidesCommand(page, 'undo')
    await expect(page.locator('.thumb')).toHaveCount(3)
  },
  'a group': async (page) => {
    await selectAllObjects(page)
    await page.keyboard.press('Delete')
    for (const _ of ['one', 'two']) {
      await sendSlidesCommand(page, 'insert-wordart')
      await lookWhenStill(page)
    }
    await page.keyboard.press('Escape')
    await page.keyboard.press('ControlOrMeta+a')
    await sendSlidesCommand(page, 'group')
    await lookWhenStill(page)
  },
  'an animated title': async (page) => {
    await selectTitle(page)
    await page.getByRole('button', { name: '애니메이션', exact: true }).click()
    await page.locator('.ribbon').getByRole('button', { name: '날아오기' }).first().click()
    await lookWhenStill(page)
    await selectTitle(page)
  },
}
everyEntryDoesSomething('PowerPoint', openPlan, SITUATIONS, 24, ['정렬 ▸ 다시 그룹화'])

const ABSENT = [
  ...['name-with-ai', 'spelling', 'translate', 'file-move', 'file-rename', 'open-recent'],
  ...['open-new-window', 'close', 'settings', 'dev-tools', 'window-items', 'extra-file-items'],
]
const count = (nodes: readonly MenuNode[]): number =>
  nodes.reduce((sum, node) => {
    if (node === '---') return sum
    if (typeof node === 'string') return sum + (ABSENT.includes(node) ? 0 : 1)
    if ('submenu' in node) return sum + count(node.items)
    return sum + ('slot' in node && ABSENT.includes(node.slot) ? 0 : 1)
  }, 0)
const TOPS = ['파일', '편집', '보기', '삽입', '서식', '정렬', '도구', '슬라이드 쇼']
const NOT_IN_A_BROWSER =
  /AI|번역|맞춤법|업데이트|GenOffice|Genspark|개발자|최소화|새 창|▸ (설정…|닫기|이동…|이름 바꾸기…)$/

for (const platform of ['MacIntel', 'Win32'])
  test(`PowerPoint: the menu on ${platform} has what a browser can do, and nothing else`, async ({
    page,
  }) => {
    await pretendToBeOn(page, platform)
    const problems = await openPlan(page)
    const idle = await readMenu(page)
    expect(idle.some((entry) => entry.submenu && !entry.enabled)).toBe(true)
    await selectTitle(page)
    const entries = await readMenu(page)
    expect(entries.filter((entry) => entry.submenu)).toEqual([])
    const names = entries.map(({ name }) => name)
    expect(names.filter((name) => NOT_IN_A_BROWSER.test(name))).toEqual([])
    expect(names).toContain('도구 ▸ 동의어 사전…')
    expect(names).toContain('도움말 ▸ Clara Office 정보')
    expect([...new Set(names.map((name) => name.split(' ▸ ')[0]))]).toEqual([...TOPS, '도움말'])
    expect(TOPS.map((top) => names.filter((name) => name.startsWith(`${top} ▸`)).length)).toEqual(
      MENU_LAYOUT.slice(0, TOPS.length).map(({ items }) => count(items)),
    )
    expect(problems).toEqual([])
  })
