import { expect, test, type Locator, type Page } from '@playwright/test'
import { unzipSync } from 'fflate'
import {
  HIDE_FROM_AI,
  askAsAgent,
  changedParts,
  expectNoTraceOf,
  confirmHiding,
  open,
  openNew,
  sample,
  save,
} from './editor'
import { goTo, isReady, select, tab } from './pdf'

const picture = Object.entries(unzipSync(sample('plan.pptx'))).find(([name]) =>
  name.endsWith('.png'),
)![1]
const PNG = { name: 'p.png', mimeType: 'image/png', buffer: Buffer.from(picture) }

const TRIANGLE = { name: 'triangle.glb', mimeType: 'model/gltf-binary', buffer: triangle() }

function triangle() {
  const corners = Buffer.from(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]).buffer)
  const scene = JSON.stringify({
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
    buffers: [{ byteLength: corners.length }],
    bufferViews: [{ buffer: 0, byteLength: corners.length }],
    accessors: [
      {
        bufferView: 0,
        componentType: 5126,
        count: 3,
        type: 'VEC3',
        min: [0, 0, 0],
        max: [1, 1, 0],
      },
    ],
  })
  const json = Buffer.from(scene.padEnd(Math.ceil(scene.length / 4) * 4))
  const numbers = (...values: number[]) => Buffer.from(new Uint32Array(values).buffer)
  const chunk = (kind: string, data: Buffer) =>
    Buffer.concat([numbers(data.length), Buffer.from(kind), data])
  const chunks = Buffer.concat([chunk('JSON', json), chunk('BIN\0', corners)])
  return Buffer.concat([Buffer.from('glTF'), numbers(2, 12 + chunks.length), chunks])
}

type Spot = readonly [x: number, y: number]
const active = /\bactive\b/

function ribbonWalk(
  page: Page,
  tabs: Locator,
  expectNoBuiltInAi: (place: string) => Promise<void>,
) {
  const walked: string[] = []
  const show = async (name: string) => {
    const tab = tabs.filter({ hasText: new RegExp(`^${name}$`) })
    if (!active.test((await tab.getAttribute('class'))!)) await tab.click()
    await expect(tab).toHaveClass(active)
  }
  const walkNewTabs = async (expected: string) => {
    await expect(tabs.filter({ hasText: new RegExp(`^${expected}$`) })).toBeVisible()
    for (const name of await tabs.allInnerTexts()) {
      if (walked.includes(name)) continue
      await show(name)
      await expectNoBuiltInAi(`the tab ${name}`)
      walked.push(name)
    }
  }
  return { walked, show, walkNewTabs }
}

async function openSlides(page: Page) {
  const problems = await open(page, 'slides', 'plan.pptx')
  await expect(page.locator('.thumb')).toHaveCount(3, { timeout: 30_000 })
  const at = async ([x, y]: Spot) => {
    const slide = (await page.locator('.stage-rel').boundingBox())!
    return [slide.x + slide.width * x, slide.y + slide.height * y] as const
  }
  return {
    problems,
    click: async (spot: Spot, button?: 'right') =>
      page.mouse.click(...(await at(spot)), { button }),
    doubleClick: async (spot: Spot) => page.mouse.dblclick(...(await at(spot))),
    wheel: async (spot: Spot) => {
      await page.mouse.move(...(await at(spot)))
      await page.mouse.wheel(0, 300)
    },
    show: async (number: number) => {
      await page
        .locator('.thumb')
        .nth(number - 1)
        .click()
      await expect(page.getByText(`슬라이드 ${number}/3`)).toBeVisible()
    },
  }
}
const expectNoAiInSlides = (page: Page) => (place: string) =>
  expectNoTraceOf(/AI|번역|맞춤법|Genspark/, page, place)

const TITLE: Spot = [0.5, 0.39]
const BLANK: Spot = [0.97, 0.97]
const PICTURE: Spot = [0.7, 0.65]
const CHART: Spot = [0.4, 0.5]
const TABLE: Spot = [0.5, 0.18]
const DIAGRAM: Spot = [0.5, 0.5]
const MODEL: Spot = [0.42, 0.6]

test('PowerPoint: no ribbon tab, right-click menu or bar offers a built-in AI', async ({
  page,
}) => {
  test.setTimeout(120_000)
  const slides = await openSlides(page)
  const expectNoBuiltInAi = expectNoAiInSlides(page)
  const tabs = page.locator('.ribbon-tab:not(.ribbon-tab-file)')
  const { walked, show, walkNewTabs } = ribbonWalk(page, tabs, expectNoBuiltInAi)
  const menu = page.locator('.ctx-menu:not(.ctx-submenu)')
  const readMenu = async (place: string, openIt: () => Promise<void>) => {
    await openIt()
    await expect(menu).toBeVisible()
    await expectNoBuiltInAi(`the right-click menu on ${place}`)
    await page.keyboard.press('Escape')
    await expect(menu).toHaveCount(0)
  }

  await walkNewTabs('홈')
  await readMenu('a slide', () => slides.click(BLANK, 'right'))
  await readMenu('a thumbnail', () => page.locator('.thumb').first().click({ button: 'right' }))
  const lastThumbnail = page.locator('.thumb').last()
  await readMenu('the space below the thumbnails', async () => {
    const { x, y, height } = (await lastThumbnail.boundingBox())!
    await page.mouse.click(x + 20, y + height + 60, { button: 'right' })
  })

  await slides.click(TITLE)
  await walkNewTabs('도형 서식')
  await readMenu('a shape', () => slides.click(TITLE, 'right'))
  await slides.doubleClick(TITLE)
  await expect(page.locator('.slide-text-editor')).toBeFocused()
  await readMenu('text', () => slides.click(TITLE, 'right'))
  await slides.click(BLANK)

  await slides.show(2)
  await slides.click(PICTURE)
  await walkNewTabs('그림 서식')
  await readMenu('a picture', () => slides.click(PICTURE, 'right'))
  await slides.show(3)
  await slides.click(CHART)
  await walkNewTabs('차트 디자인')
  await readMenu('a chart', () => slides.click(CHART, 'right'))

  const insert = async (name: string | RegExp) => {
    await show('삽입')
    await page.locator('button.rb-big:not(.rb-group-fold)', { hasText: name }).click()
  }
  await slides.show(1)
  await insert(/^표$/)
  await page.locator('.rb-table-cell').nth(22).click()
  await walkNewTabs('테이블 레이아웃')
  await readMenu('a table', () => slides.click(TABLE, 'right'))
  await slides.doubleClick(TABLE)
  await expect(page.locator('.slide-text-editor')).toBeFocused()
  await readMenu('text in a table', () => slides.click(TABLE, 'right'))
  await slides.click(BLANK)
  await insert('SmartArt')
  await page.locator('.rb-drop button').first().click()
  await walkNewTabs('SmartArt 디자인')
  await readMenu('a diagram', () => slides.click(DIAGRAM, 'right'))
  const chooser = page.waitForEvent('filechooser')
  await insert('3D 모델')
  await (await chooser).setFiles(TRIANGLE)
  await walkNewTabs('3D 모델')
  await readMenu('a 3D model', () => slides.click(MODEL, 'right'))

  expect(walked.join(' · ')).toBe(
    '홈 · 삽입 · 그리기 · 디자인 · 전환 · 애니메이션 · 슬라이드 쇼 · 녹화 · 검토 · 보기 · ' +
      '도형 서식 · 그림 서식 · 차트 디자인 · 테이블 디자인 · 테이블 레이아웃 · SmartArt 디자인 · 3D 모델',
  )
  await page.locator('.ribbon-tab.active').click()
  await expect(page.locator('.ribbon.ribbon-collapsed')).toBeVisible()
  await expectNoBuiltInAi('a collapsed ribbon')
  expect(slides.problems).toEqual([])
})

test('PowerPoint: the File menu of a Windows computer offers no built-in AI', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'platform', { get: () => 'Win32' })
  })
  const { problems } = await openSlides(page)
  await page.locator('.ribbon-tab-file').click()
  await expect(page.locator('.file-menu')).toContainText('다른 이름으로 저장')
  await expectNoAiInSlides(page)('the File menu')
  expect(problems).toEqual([])
})

test('PowerPoint: the key of the assistant does nothing to a selected picture', async ({
  page,
}) => {
  const slides = await openSlides(page)
  await slides.show(2)
  await slides.click(PICTURE)
  await expect(page.getByRole('button', { name: '그림 서식' })).toBeVisible()
  await page.keyboard.press('ControlOrMeta+k')
  await slides.wheel(BLANK)
  await expect(page.getByText('슬라이드 3/3')).toBeVisible()
  await expectNoAiInSlides(page)('the next slide')
  expect(slides.problems).toEqual([])
})

test('PowerPoint: the thesaurus still finds words', async ({ page }) => {
  const slides = await openSlides(page)
  await slides.doubleClick(TITLE)
  await expect(page.locator('.slide-text-editor')).toBeFocused()
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type('happy')
  await page.keyboard.press('ControlOrMeta+a')
  await page.getByRole('button', { name: '검토', exact: true }).click()
  await page.locator('button.rb-big', { hasText: '동의어' }).click()
  await expect(page.locator('.thesaurus-sense', { hasText: 'felicitous' })).toBeVisible()
  expect(slides.problems).toEqual([])
})

test('PowerPoint: a picture is hidden from AI and shown again, and stays in the file', async ({
  page,
}) => {
  const slides = await openSlides(page)
  await slides.show(2)
  const choose = async () => {
    await slides.click(PICTURE, 'right')
    await page.locator('.ctx-menu').getByRole('button', { name: HIDE_FROM_AI }).click()
  }
  const slide = 'ppt/slides/slide2.xml'
  await choose()
  await confirmHiding(page, '제품 사진')
  const hidden = changedParts(sample('plan.pptx'), await save(page))
  expect(hidden.changed).toEqual([slide])
  expect(hidden.after(slide)).toMatch(/<p:pic>.*<go:redact label="제품 사진"\/>.*<\/p:pic>/s)

  await choose()
  await expect(page.getByRole('button', { name: /^저장 ?\(/ })).toBeEnabled()
  const shown = changedParts(sample('plan.pptx'), await save(page))
  expect(shown.after(slide)).not.toContain('제품 사진')
  expect(slides.problems).toEqual([])
})

async function openWorkbook(page: Page) {
  const problems = await open(page, 'sheets', 'sales.xlsx')
  await expect(page.getByText('통합 문서를 모두 로드했습니다').first()).toBeVisible({
    timeout: 30_000,
  })
  const grid = page.locator('canvas[id^=univer-sheet-main-canvas]')
  return {
    problems,
    grid,
    click: ([x, y]: Spot, button?: 'right') => grid.click({ position: { x, y }, button }),
    drag: async (start: Spot, end: Spot) => {
      const { x, y } = (await grid.boundingBox())!
      await page.mouse.move(x + start[0], y + start[1])
      await page.mouse.down()
      await page.mouse.move(x + end[0], y + end[1], { steps: 4 })
      await page.mouse.up()
    },
    address: () => page.locator('[data-u-comp=defined-name] input').inputValue(),
  }
}
const CELL: Spot = [110, 97]
const FREE_CELL: Spot = [700, 97]

test('Excel: no ribbon tab, right-click menu or button beside a selection offers a built-in AI', async ({
  page,
}) => {
  test.setTimeout(120_000)
  const workbook = await openWorkbook(page)
  const expectNoBuiltInAi = (place: string) => expectNoTraceOf(/AI|번역|Genspark/, page, place)
  const tabs = page.locator('.ribbon-tabs > button:not(.qa-btn)')
  const { walked, show, walkNewTabs } = ribbonWalk(page, tabs, expectNoBuiltInAi)
  const readMenu = async (place: string, entry: string, openIt: () => Promise<void>) => {
    await openIt()
    await expect(page.getByText(entry, { exact: true }).last()).toBeVisible()
    await expectNoBuiltInAi(`the right-click menu on ${place}`)
    await page.keyboard.press('Escape')
  }

  await workbook.click(CELL)
  await walkNewTabs('홈')
  await readMenu('a cell', HIDE_FROM_AI, () => workbook.click(CELL, 'right'))
  await workbook.drag(CELL, [260, 180])
  await expect(page.getByText(/^개수: \d+$/)).toBeVisible()
  await expectNoBuiltInAi('beside a selection')
  await readMenu('a selection', HIDE_FROM_AI, () => workbook.click([150, 120], 'right'))
  await readMenu('a sheet', '이름 바꾸기', () =>
    page.getByText('매출', { exact: true }).last().click({ button: 'right' }),
  )

  await workbook.click(CELL)
  await show('삽입')
  await page.getByRole('button', { name: '표', exact: true }).click()
  await walkNewTabs('테이블 디자인')

  await workbook.click(FREE_CELL)
  await show('삽입')
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: /^그림/ }).click()
  await (await chooser).setFiles(PNG)
  const inserted = page.locator('img.xlsx-image')
  await inserted.click()
  await walkNewTabs('그림 서식')
  await readMenu('a picture', '복사', () => inserted.click({ button: 'right' }))

  await show('삽입')
  await page.getByRole('button', { name: '도형' }).click()
  await page.locator('.rb-shape-cell').first().click()
  await workbook.drag([400, 300], [500, 380])
  const shape = page.locator('.xlsx-shape-drawn')
  await shape.click()
  await walkNewTabs('도형 서식')
  await readMenu('a shape', '복사', () => shape.click({ button: 'right' }))

  await page.getByText('요약', { exact: true }).last().click()
  const chart = page.locator('.chart-svg')
  const corner = { x: 5, y: 5 }
  await chart.click({ position: corner })
  await walkNewTabs('차트 디자인')
  await readMenu('a chart', '차트 삭제', () => chart.click({ position: corner, button: 'right' }))

  expect(walked.join(' · ')).toBe(
    '홈 · 삽입 · 페이지 레이아웃 · 수식 · 데이터 · 검토 · 보기 · ' +
      '테이블 디자인 · 그림 서식 · 도형 서식 · 차트 디자인',
  )
  await page.locator('.ribbon-tabs > button.active').click()
  await expect(page.locator('.excel-header.ribbon-collapsed')).toBeVisible()
  await expectNoBuiltInAi('a collapsed ribbon')
  expect(workbook.problems).toEqual([])
})

test('PDF: no ribbon tab, right-click menu or bar beside a selection offers a built-in AI', async ({
  page,
}) => {
  test.setTimeout(120_000)
  const problems = await open(page, 'pdf', 'guide.pdf')
  await isReady(page)
  const expectNoBuiltInAi = (place: string) =>
    expectNoTraceOf(/AI|번역|요약|텍스트 인식|OCR|Genspark/, page, place)
  const { walked, walkNewTabs } = ribbonWalk(page, page.locator('.ribbon-tab'), expectNoBuiltInAi)
  await walkNewTabs('홈')
  expect(walked.join(' · ')).toBe('홈 · 주석 · 편집 · 페이지 · 보기 · Fill Form · Form Design')

  const menu = page.locator('.thumb-menu')
  const readMenu = async (place: string, target: Locator, position?: { x: number; y: number }) => {
    await target.click({ button: 'right', position })
    await expect(menu).toBeVisible()
    await expectNoBuiltInAi(`the right-click menu on ${place}`)
    await page.mouse.click(1000, 20)
    await expect(menu).toHaveCount(0)
  }
  await goTo(page, 1)
  await readMenu('a thumbnail', page.locator('.pdf-thumb').first())
  await tab(page, 'Form Design')
  await readMenu('the page of a form', page.locator('.pdf-page').first(), { x: 300, y: 500 })
  await tab(page, '홈')
  await page
    .locator('.pdf-page')
    .first()
    .click({ button: 'right', position: { x: 300, y: 500 } })
  await expectNoBuiltInAi('the right-click menu on a page')
  await page.keyboard.press('Escape')

  await select(page, page, 'How we run')
  await expectNoBuiltInAi('beside a selection')
  expect(problems).toEqual([])
})

for (const [editor, ready] of [
  ['pdf', '.pdf-page-content canvas'],
  ['sheets', 'canvas[id^=univer-sheet-main-canvas]'],
  ['slides', '.thumb'],
] as const)
  test(`a new file in ${editor} does not speak of a built-in AI`, async ({ page }) => {
    const problems = await openNew(page, editor)
    await expect(page.locator(ready)).toBeVisible({ timeout: 30_000 })
    await expect(page.getByRole('button', { name: /^(다른 이름으로 )?저장/ }).first()).toBeVisible()
    await expectNoTraceOf(/AI|번역|Genspark/, page, 'a new file')
    expect(problems).toEqual([])
  })

test('Excel: a cell hidden from AI keeps its value and does not reach an agent', async ({
  page,
}) => {
  const workbook = await openWorkbook(page)
  await workbook.click(CELL)
  const address = await workbook.address()
  const readAsAgent = async () =>
    JSON.stringify(await askAsAgent(page, 'sheets', 'read_sheet', { addresses: [address] }))
  const value = await readAsAgent()
  const choose = async () => {
    await workbook.click(CELL, 'right')
    await page.getByText(HIDE_FROM_AI, { exact: true }).click()
  }

  await choose()
  await confirmHiding(page, '지점 이름')
  await expect.poll(readAsAgent).toContain('{{지점 이름}}')
  const sheet = 'xl/worksheets/sheet1.xml'
  const saved = changedParts(sample('sales.xlsx'), await save(page))
  expect(saved.after('xl/gxRedactions.json')).toContain('지점 이름')
  const values = (xml: string) => [...xml.matchAll(/<(?:v|t|f)\b[^>]*>[^<]*/g)].join()
  expect(values(saved.after(sheet))).toBe(values(saved.before(sheet)))

  await choose()
  await expect.poll(readAsAgent).toBe(value)
  expect(workbook.problems).toEqual([])
})
