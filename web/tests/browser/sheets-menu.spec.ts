import { expect, test, type Page } from '@playwright/test'
import { open, pretendToBeOn } from './editor'
import { button, everyEntryDoesSomething, menus, readMenu, type Situations } from './menu'

const grid = (page: Page) => page.locator('canvas[id^=univer-sheet-main-canvas]')
const selectCell = (page: Page) => grid(page).click({ position: { x: 110, y: 97 } })

async function openSales(page: Page) {
  const problems = await open(page, 'sheets', 'sales.xlsx')
  await expect(page.getByText('통합 문서를 모두 로드했습니다').first()).toBeVisible({
    timeout: 30_000,
  })
  await selectCell(page)
  return problems
}
async function typeNumber(page: Page) {
  await page.keyboard.type('123')
  await page.keyboard.press('Enter')
}
const SITUATIONS: Situations = {
  'a selected cell': async () => {},
  'an edited cell': typeNumber,
  'an undone edit': async (page) => {
    await typeNumber(page)
    await page.keyboard.press('ControlOrMeta+z')
  },
}
everyEntryDoesSomething('Excel', openSales, SITUATIONS, 2)

const FILE = [
  '통합 문서 열기…',
  '저장',
  '다른 이름으로 저장…',
  '인쇄…',
  'PDF 내보내기…',
  'CSV 내보내기…',
]
for (const platform of ['MacIntel', 'Win32'])
  test(`Excel: the menu on ${platform} has what a browser can do, and nothing else`, async ({
    page,
  }) => {
    await pretendToBeOn(page, platform)
    const problems = await openSales(page)
    expect((await readMenu(page)).map(({ name }) => name)).toEqual([
      ...FILE.map((label) => `파일 ▸ ${label}`),
      ...['실행 취소', '다시 실행', '잘라내기', '복사', '붙여넣기', '모두 선택'].map(
        (l) => `편집 ▸ ${l}`,
      ),
      '보기 ▸ 전체 화면',
      '도움말 ▸ Clara Office 정보',
      '도움말 ▸ 에이전트 연결…',
      '도움말 ▸ 내 설정 지우기…',
    ])
    await button(page).click()
    await menus(page).getByRole('menuitem', { name: '파일' }).click()
    const save = menus(page).last().getByRole('menuitem', { name: '저장', exact: true })
    await expect(save).toHaveAttribute(
      'aria-keyshortcuts',
      platform === 'MacIntel' ? 'Meta+S' : 'Control+S',
    )
    expect(problems).toEqual([])
  })
