import { readFileSync } from 'node:fs'
import { expect, test, type FrameLocator, type Page } from '@playwright/test'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import type { AgentTool } from '../../embed/agent-tools'
import type { EditorSettings } from '../../embed/embed'
import {
  accept,
  asksBeforeLeaving,
  EDITORS,
  embed,
  NAMES,
  type OfficeEditor,
  outcome,
  press,
  received,
  refuseWith,
  SHEET,
  untilAskedToStoreWithoutAnswering,
  visit,
} from './application'
import { changedParts, confirmHiding, HIDE_FROM_AI, sendMenuCommand } from './editor'

const AS_ESM = 'data:text/javascript,'
const toolsFile = readFileSync(new URL('../../dist/agent-tools.js', import.meta.url), 'utf8')
const { agentTools } = (await import(AS_ESM + encodeURIComponent(toolsFile))) as {
  agentTools: Record<OfficeEditor, AgentTool[]>
}

type Answer = Record<string, never>
const ask = (page: Page, name: string, input?: object) =>
  page.evaluate(([name, input]) => window.editor.runAgentCommand(name, input), [
    name,
    input,
  ] as const) as Promise<Answer>
const refusal = (page: Page, name: string, input?: object) =>
  ask(page, name, input).then(
    () => 'not refused',
    (error: Error) => error.message,
  )
const read = async (page: Page, name: string, input?: object) =>
  JSON.stringify(await ask(page, name, input))

async function open(
  page: Page,
  baseURL: string,
  editor: OfficeEditor,
  settings: Partial<EditorSettings> = {},
  bytes?: Buffer,
): Promise<FrameLocator> {
  await visit(page)
  const { name, file, ready } = EDITORS[editor]
  const frame = await embed(
    page,
    baseURL,
    editor,
    { name, bytes: bytes ?? file },
    {
      agents: true,
      ...settings,
    },
  )
  expect(await outcome(page)).toBe('opened')
  await expect(ready(frame)).toBeVisible()
  return frame
}
async function save(page: Page, count = 1) {
  await page.locator('iframe').focus()
  await press(page, 's')
  await expect.poll(async () => (await received(page)).length).toBe(count)
  return (await received(page)).at(-1)!.bytes
}

type Shown = Record<'read' | 'undo' | 'select' | 'goTo' | 'save', string>
const NAMED: Record<OfficeEditor, Shown> = {
  word: {
    read: 'read_document',
    undo: 'undo_document',
    select: 'get_document_selection',
    goTo: 'go_to_block',
    save: 'save_document',
  },
  excel: {
    read: 'read_sheet',
    undo: 'undo_sheet',
    select: 'get_sheet_selection',
    goTo: 'go_to_range',
    save: 'save_sheet',
  },
  powerpoint: {
    read: 'read_deck',
    undo: 'undo_deck',
    select: 'get_deck_selection',
    goTo: 'go_to_slide',
    save: 'save_deck',
  },
}
const CELLS = ['A1', 'B2', 'B4', 'B5', 'B6', 'H20', 'H21', 'H22', 'H23', 'H24', 'H25']
const readAll = (page: Page, editor: OfficeEditor) =>
  read(page, NAMED[editor].read, editor === 'excel' ? { addresses: CELLS } : {})

interface Deck {
  slides: { elements: { id: string; type: string; text?: string }[] }[]
}
const deckOf = async (page: Page) => (await ask(page, 'read_deck')) as unknown as Deck
const changes: Record<OfficeEditor, (page: Page, text: string) => Promise<Answer>> = {
  word: (page, text) =>
    ask(page, 'insert_content', { html: `<p>${text}</p>`, afterBlockIndex: 11 }),
  excel: (page, value) =>
    ask(page, 'apply_sheet_ops', {
      ops: [{ op: 'set_cell', sheet: '매출', address: 'H20', value }],
    }),
  async powerpoint(page, text) {
    const el = (await deckOf(page)).slides[0]!.elements[1]!.id
    const paragraphs = [{ runs: [{ text }] }]
    return ask(page, 'apply_slide_ops', {
      ops: [{ op: 'setText', target: { slide: 0, el }, paragraphs }],
    })
  },
}
const FIRST_WORDS = { word: '물류 운영 보고서', excel: '동부', powerpoint: '사업 계획' }
const CHANGED_WITH_IT = {
  word: ['docProps/core.xml', 'word/document.xml'],
  excel: [SHEET],
  powerpoint: ['ppt/slides/slide1.xml'],
}
const BY_AGENT = 'written by the agent'
const PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='

const slideOf = (frame: FrameLocator) => frame.locator('.stage-wrap canvas').last()
const finishTyping = async (page: Page, editor: OfficeEditor) => {
  if (editor === 'powerpoint') await page.keyboard.press('Escape')
}

for (const editor of NAMES) {
  const { undo, select, goTo, save: saveCommand } = NAMED[editor]
  const { file, type } = EDITORS[editor]
  const change = changes[editor]

  test(`${editor}: an agent reads the document`, async ({ page, baseURL }) => {
    await open(page, baseURL!, editor)
    expect(await readAll(page, editor)).toContain(FIRST_WORDS[editor])
  })

  test(`${editor}: an agent changes the document, and the saved file has only that change`, async ({
    page,
    baseURL,
  }) => {
    await open(page, baseURL!, editor)
    await change(page, BY_AGENT)
    expect(await readAll(page, editor)).toContain(BY_AGENT)
    await expect.poll(() => page.evaluate(() => window.unsaved)).toEqual([true])
    const saved = changedParts(file, await save(page))
    expect(saved.changed).toEqual(CHANGED_WITH_IT[editor])
    const part = CHANGED_WITH_IT[editor].at(-1)!
    const pieces = (xml: string) => xml.split(/(?=<w:p[ >]|<w:sectPr|<c |<row |<p:sp>)/)
    const before = pieces(saved.before(part))
    const isNew = pieces(saved.after(part)).filter((each) => !before.includes(each))
    expect(isNew.join('')).toContain(BY_AGENT)
    expect(isNew.length).toBeLessThanOrEqual(3)
  })

  test(`${editor}: an agent undoes its changes, one after the other`, async ({ page, baseURL }) => {
    await open(page, baseURL!, editor)
    const untouched = await readAll(page, editor)
    expect(await refusal(page, undo)).toContain('there is no change of yours')
    await change(page, 'first')
    const afterFirst = await readAll(page, editor)
    await change(page, 'second')
    await ask(page, undo)
    expect(await readAll(page, editor)).toBe(afterFirst)
    await ask(page, undo)
    expect(await readAll(page, editor)).toBe(untouched)
    expect(await refusal(page, undo)).toContain('there is no change of yours')
  })

  test(`${editor}: an agent hears what the person selected`, async ({ page, baseURL }) => {
    const frame = await open(page, baseURL!, editor)
    if (editor === 'word') {
      await frame.locator('.doc-page p', { hasText: '작성 윤가온' }).click({ clickCount: 3 })
      await expect
        .poll(() => ask(page, select))
        .toMatchObject({ blocks: [1, 1], collapsed: false, text: /^새들녘유통 물류기획팀/ })
    } else if (editor === 'excel') {
      await EDITORS.excel.ready(frame).click({ position: { x: 130, y: 97 } })
      await expect
        .poll(async () => JSON.stringify(await ask(page, select)))
        .toMatch(/"range":"[AB]\d","values":\[\["/)
    } else {
      const { width, height } = (await slideOf(frame).boundingBox())!
      await slideOf(frame).click({ position: { x: width / 2, y: height * 0.38 } })
      await expect
        .poll(() => ask(page, select))
        .toEqual({ slide: 0, elements: ['e_2'], types: ['text'] })
    }
  })

  test(`${editor}: an agent takes the person to a place`, async ({ page, baseURL }) => {
    const frame = await open(page, baseURL!, editor)
    if (editor === 'word') {
      const paragraph = frame.locator('.doc-page > *').filter({ hasText: '2.3 센터별 비교' })
      await expect(paragraph.first()).not.toBeInViewport()
      await ask(page, goTo, { block: 16 })
      await expect(paragraph.first()).toBeInViewport()
      expect(await ask(page, select)).toMatchObject({ blocks: [16, 16], text: '2.3 센터별 비교' })
      expect(await refusal(page, goTo, { block: 400 })).toContain('out of range')
    } else if (editor === 'excel') {
      await ask(page, goTo, { range: '요약!A2:B4' })
      expect(await ask(page, select)).toMatchObject({ sheet: '요약', range: 'A2:B4' })
      await ask(page, goTo, { range: 'E30', sheet: '매출' })
      expect(await ask(page, select)).toMatchObject({ sheet: '매출', range: 'E30' })
      expect(await refusal(page, goTo, { range: 'Nowhere!A1' })).toContain('no worksheet')
    } else {
      const picture = (await deckOf(page)).slides[1]!.elements.find(
        ({ type }) => type === 'picture',
      )!
      await ask(page, goTo, { slide: 1, el: picture.id })
      await expect(
        frame.getByText('Slide 2 of 3').or(frame.getByText('Slide 2/3')).first(),
      ).toBeVisible()
      expect(await ask(page, select)).toEqual({
        slide: 1,
        elements: [picture.id],
        types: ['picture'],
      })
      expect(await refusal(page, goTo, { slide: 9 })).toContain('out of range')
    }
  })

  test(`${editor}: an agent does not undo what the person did after it`, async ({
    page,
    baseURL,
  }) => {
    const frame = await open(page, baseURL!, editor)
    await change(page, BY_AGENT)
    await type(page, frame, 'typed later ')
    await finishTyping(page, editor)
    await expect.poll(() => readAll(page, editor)).toContain('typed later')
    expect(await refusal(page, undo)).toMatch(/the user has edited since your last change/)
    const both = await readAll(page, editor)
    expect(both).toContain('typed later')
    expect(both).toContain(BY_AGENT)

    await press(page, 'z')
    await expect.poll(() => readAll(page, editor)).not.toContain('typed later')
    if (editor === 'word') await expect.poll(() => refusal(page, undo)).toBe('not refused')
    else await ask(page, undo)
    expect(await readAll(page, editor)).not.toContain(BY_AGENT)
  })

  test(`${editor}: an agent does not undo what the person brought back`, async ({
    page,
    baseURL,
  }) => {
    const frame = await open(page, baseURL!, editor)
    await change(page, BY_AGENT)
    const changed = await readAll(page, editor)
    await ask(page, undo)
    await page.locator('iframe').focus()
    if (editor === 'word') await frame.locator('.doc-page p').first().click()
    await press(page, 'Shift+z')
    await expect.poll(() => readAll(page, editor)).toBe(changed)
    expect(await refusal(page, undo)).toContain('there is no change of yours')
    expect(await readAll(page, editor)).toBe(changed)
  })

  test(`${editor}: an agent saves the document, and can still undo`, async ({ page, baseURL }) => {
    await open(page, baseURL!, editor)
    await change(page, BY_AGENT)
    await ask(page, saveCommand)
    const [saved] = await received(page)
    expect(saved).toMatchObject({ kind: 'document', name: EDITORS[editor].name })
    expect(changedParts(file, saved!.bytes).changed).toEqual(CHANGED_WITH_IT[editor])
    await expect.poll(() => refusal(page, undo)).toBe('not refused')
    expect(await readAll(page, editor)).not.toContain(BY_AGENT)
    await page.evaluate(() => {
      window.answer = () => {
        throw new Error('The shelf is full')
      }
    })
    await change(page, BY_AGENT)
    expect(await refusal(page, saveCommand)).toContain('The shelf is full')
  })

  test(`${editor}: while the document is only viewed, an agent reads and changes nothing`, async ({
    page,
    baseURL,
  }) => {
    await open(page, baseURL!, editor)
    await change(page, BY_AGENT)
    const before = await readAll(page, editor)
    await page.evaluate(() => window.editor.set({ mode: 'viewing' }))
    for (const { name } of agentTools[editor]) {
      if (/^(read|get|go)_/.test(name)) continue
      expect(await refusal(page, name), name).toContain('open for viewing only')
    }
    expect(await readAll(page, editor)).toBe(before)
    await ask(page, select)
    await ask(
      page,
      goTo,
      { word: { block: 3 }, excel: { range: 'B3' }, powerpoint: { slide: 1 } }[editor],
    )
    await page.evaluate(() => window.editor.set({ mode: 'editing' }))
    await expect.poll(() => refusal(page, undo)).toBe('not refused')
  })

  test(`${editor}: every command is refused until the application allows agents`, async ({
    page,
    baseURL,
  }) => {
    await open(page, baseURL!, editor, { agents: undefined })
    const refuseAll = async () => {
      for (const { name } of agentTools[editor])
        expect(await refusal(page, name), name).toContain('does not allow agents')
    }
    await refuseAll()
    await page.evaluate(() => window.editor.set({ agents: true }))
    await change(page, BY_AGENT)
    await page.evaluate(() => window.editor.set({ agents: false }))
    await refuseAll()
  })

  test(`${editor}: a command that does not exist or has a wrong input says so`, async ({
    page,
    baseURL,
  }) => {
    await open(page, baseURL!, editor)
    expect(await refusal(page, 'format_disk')).toContain(`it has ${NAMED[editor].read}`)
    expect(await refusal(page, goTo, { place: 1 })).toMatch(/Unrecognized key: "place"/)
  })
}

test('word: an agent undoes the change of every command that makes one', async ({
  page,
  baseURL,
}) => {
  await open(page, baseURL!, 'word')
  const untouched = await readAll(page, 'word')
  const html = `<p>${BY_AGENT}</p>`
  const picture = `data:image/png;base64,${PNG}`
  const commands: [name: string, input: object][] = [
    ['insert_content', { html, afterBlockIndex: 3 }],
    ['replace_blocks', { startBlockIndex: 3, endBlockIndex: 4, html }],
    ['apply_ops', { ops: [{ op: 'deleteBlocks', target: { blockIndexes: [3] } }] }],
    ['insert_picture', { url: picture, afterBlockIndex: 3 }],
    ['insert_picture_at_selection', { dataUrl: picture }],
  ]
  for (const [name, input] of commands) {
    await ask(page, name, input)
    expect(await readAll(page, 'word'), name).not.toBe(untouched)
    await ask(page, 'undo_document')
    expect(await readAll(page, 'word'), name).toBe(untouched)
  }
})

for (const editor of NAMES)
  test(`${editor}: a change is not reported as done when the application switches to viewing first`, async ({
    page,
    baseURL,
  }) => {
    await open(page, baseURL!, editor)
    const before = await readAll(page, editor)
    const outcome = changes[editor](page, BY_AGENT).then(
      () => 'done',
      (error: Error) => error.message,
    )
    await page.evaluate(() => window.editor.set({ mode: 'viewing' }))
    const [said, after] = [await outcome, await readAll(page, editor)]
    if (said === 'done') expect(after).toContain(BY_AGENT)
    else expect(after).toBe(before)
  })

test('commands settle when the editor is removed', async ({ page, baseURL }) => {
  await open(page, baseURL!, 'word')
  const said = await page.evaluate(async () => {
    const { editor } = window
    const during = editor.runAgentCommand('read_document').catch((error: Error) => error.message)
    editor.remove()
    const after = editor.set({ theme: 'dark' }).catch((error: Error) => error.message)
    return [await during, await after]
  })
  expect(said).toEqual(['the editor was removed', 'the editor was removed'])
})

const KOREAN = { language: 'ko' }

test('word: what the person hides reaches an agent neither by a selection nor by a search', async ({
  page,
  baseURL,
}) => {
  const frame = await open(page, baseURL!, 'word', KOREAN)
  const words = '서부센터는 4월에 지게차'
  const paragraph = frame.locator('.doc-page p', { hasText: words })
  await paragraph.click({ clickCount: 3 })
  await paragraph.click({ button: 'right' })
  await frame.locator('.ctx-menu').getByRole('button', { name: HIDE_FROM_AI }).click()
  await confirmHidingIn(frame, '센터 소식')
  await paragraph.click({ clickCount: 3 })
  expect(await ask(page, 'get_document_selection')).toMatchObject({ text: '{{센터 소식}}' })
  expect(await readAll(page, 'word')).toContain('{{센터 소식}}')
  const search = (op: object) => refusal(page, 'apply_ops', { ops: [op], dryRun: true })
  const right = { op: 'findReplace', find: '지게차', replace: 'x' }
  const wrong = { op: 'findReplace', find: '비행기', replace: 'x' }
  const reason = await search(right)
  expect(reason).toContain('it is not searched')
  for (const op of [
    wrong,
    { ...right, target: { blockIndexes: [10] } },
    { op: 'setMatchedFont', text: '지게차', bold: true },
    { op: 'setFont', bold: true, target: { containsText: '지게차' } },
  ])
    expect(await search(op)).toBe(reason)
  expect(await search({ ...right, find: '상반기', target: { blockIndexes: [0, 3] } })).toBe(
    'not refused',
  )
  expect(
    await refusal(page, 'apply_ops', {
      ops: [{ op: 'deleteBlocks', target: { blockIndexes: [10] } }],
    }),
  ).toContain('could delete it')
})

test('word: hidden text is not reached through the operations before it, nor deleted with its table', async ({
  page,
  baseURL,
}) => {
  const frame = await open(page, baseURL!, 'word', KOREAN)
  const cell = frame.locator('.doc-page td p', { hasText: '동부센터' }).first()
  await cell.click({ clickCount: 3 })
  await cell.click({ button: 'right' })
  await frame.locator('.ctx-menu').getByRole('button', { name: HIDE_FROM_AI }).click()
  await confirmHidingIn(frame, '센터')
  await expect
    .poll(() => readAll(page, 'word'))
    .toContain('19|table|지점입고 건수평균 처리 시간오배송률담당{{센터}}')
  const before = await readAll(page, 'word')
  const refused = (...ops: object[]) => refusal(page, 'apply_ops', { ops })
  const remove = (block: number) => ({ op: 'deleteBlocks', target: { blockIndexes: [block] } })
  const guess = { op: 'setMatchedFont', text: '동부', bold: true, target: { blockIndexes: [18] } }
  const target = { blockIndexes: [19] }
  expect(await refused(remove(0), remove(18))).toContain('a batch of its own')
  expect(await refused(remove(0), guess)).toContain('a batch of its own')
  expect(await refused({ op: 'deleteTableRow', target, row: 1 })).toContain('could delete it')
  expect(await refused({ op: 'deleteTableColumn', target, col: 0 })).toContain('could delete it')
  expect(await readAll(page, 'word')).toBe(before)
  const bold = { op: 'setFont', bold: true, target }
  expect(await refused(bold, { op: 'setList', target: { blockIndexes: [3] } })).toBe('not refused')
  expect(await refused(remove(3))).toBe('not refused')
})

test('word: a text box inside of what the person hides does not reach an agent', async ({
  page,
  baseURL,
}) => {
  const frame = await open(page, baseURL!, 'word', KOREAN)
  const inTheBox = '핵심 지표 한눈에 보기'
  const readBox = async () =>
    (await readAll(page, 'word')) +
    (await read(page, 'read_blocks', { startBlockIndex: 7, endBlockIndex: 9 }))
  expect((await readBox()).split(inTheBox)).toHaveLength(3)
  const first = frame.locator('.doc-page p').first()
  await first.click()
  await press(page, 'a')
  await first.click({ button: 'right' })
  await frame.locator('.ctx-menu').getByRole('button', { name: HIDE_FROM_AI }).click()
  await confirmHidingIn(frame, '전부')
  await expect.poll(readBox).toContain('{{전부}}')
  expect(await readBox()).not.toContain(inTheBox)
  expect(await readBox()).toContain('[Protected content: Text box, kept as is]')
  expect(await read(page, 'get_document_selection')).not.toContain(inTheBox)
  const search = { op: 'findReplace', find: '핵심', replace: 'x', target: { blockIndexes: [8] } }
  expect(await refusal(page, 'apply_ops', { ops: [search] })).toContain('it is not searched')
})

test('excel: what the person hides reaches an agent by no command', async ({ page, baseURL }) => {
  const frame = await open(page, baseURL!, 'excel', KOREAN)
  const grid = EDITORS.excel.ready(frame)
  const position = { x: 130, y: 97 }
  await grid.click({ position })
  const selection = async () =>
    (await ask(page, 'get_sheet_selection')) as unknown as { range: string; values: unknown[][] }
  await expect.poll(async () => (await selection()).range).toMatch(/^B\d+$/)
  const { range: hidden, values } = await selection()
  const row = Number(hidden.slice(1))
  expect(values[0]![0]).toBeTruthy()
  await grid.click({ position, button: 'right' })
  await frame.getByText(HIDE_FROM_AI, { exact: true }).click()
  await confirmHidingIn(frame, '지점')
  await expect
    .poll(() => read(page, 'read_sheet', { addresses: [hidden] }))
    .toBe(`{"cells":{"${hidden}":{"value":"{{지점}}"}}}`)
  await ask(page, 'go_to_range', { range: `A${row - 1}:${hidden}` })
  expect((await selection()).values[1]![1]).toBe('{{지점}}')

  const at = { sheet: '매출' }
  const apply = (op: object, dryRun = false) =>
    refusal(page, 'apply_sheet_ops', { ops: [{ ...at, ...op }], dryRun })
  for (const op of [
    { op: 'set_formula', address: 'H20', formula: `=${hidden}` },
    { op: 'set_cell', address: 'H20', value: `=INDIRECT("${hidden}")` },
    { op: 'set_cell', sheet: '요약', address: 'H20', value: `=매출!${hidden.toLowerCase()}&""` },
    { op: 'copy_range', source: 'A1:B9', target: 'H20' },
    { op: 'delete_rows', row: 2, count: 1 },
    { op: 'duplicate_sheet' },
  ]) {
    expect(await apply(op), op.op).toMatch(/hides some cells|withheld from the model/)
    expect(await apply(op, true), op.op).toMatch(/hides some cells|withheld from the model/)
  }
  expect(await apply({ op: 'set_formula', address: 'H20', formula: `=B${row - 1}&"!"` })).toBe(
    'not refused',
  )
  const all = await readAll(page, 'excel')
  expect(all).toContain(`=B${row - 1}`)
  const parts = unzipSync(await save(page))
  expect(strFromU8(parts['xl/gxRedactions.json']!)).toContain('지점')
})

const HIDDEN_VALUE = '4820000'
const workbookThatHides = () => {
  const parts = unzipSync(EDITORS.excel.file)
  const marks = [{ startRow: 4, endRow: 4, startColumn: 2, endColumn: 2, label: 'sales' }]
  const hidden = { version: 1, sheets: [{ name: '매출', marks }] }
  parts['xl/gxRedactions.json'] = strToU8(JSON.stringify(hidden))
  return Buffer.from(zipSync(parts))
}
const cellsNear = async (page: Page, column: string, row: number) => {
  const addresses = [-2, -1, 0, 1, 2].map((by) => `${column}${row + by}`)
  const sheet = JSON.parse(await read(page, 'read_sheet')).context.sheets[0].name as string
  return read(page, 'read_sheet', { addresses, sheet })
}

test('excel: hidden cells stay hidden when rows move and when the sheet gets another name', async ({
  page,
  baseURL,
}) => {
  const frame = await open(page, baseURL!, 'excel', {}, workbookThatHides())
  const apply = (...ops: object[]) => ask(page, 'apply_sheet_ops', { ops })
  await expect.poll(() => cellsNear(page, 'C', 5)).toContain('{{sales}}')
  await apply({ op: 'rename_sheet', sheet: '매출', name: 'Sales' })
  await apply({ op: 'insert_rows', sheet: 'Sales', row: 200, count: 1 })
  expect(await cellsNear(page, 'C', 5)).toContain('"C5":{"value":"{{sales}}"}')

  await EDITORS.excel.ready(frame).click({ position: { x: 15, y: 52 }, button: 'right' })
  await frame.getByText('Delete Selected Row').click()
  await expect.poll(() => cellsNear(page, 'C', 5)).toContain('"C4":{"value":"{{sales}}"}')
  await EDITORS.excel.ready(frame).focus()
  await press(page, 'z')
  await expect.poll(() => cellsNear(page, 'C', 5)).toContain('"C5":{"value":"{{sales}}"}')
  expect(await cellsNear(page, 'C', 5)).not.toContain(HIDDEN_VALUE)
})

test('excel: a formula of the person does not show an agent what is hidden', async ({
  page,
  baseURL,
}) => {
  await open(page, baseURL!, 'excel', {}, workbookThatHides())
  const readTotals = () => read(page, 'read_sheet', { addresses: ['B2', 'B3'], sheet: '요약' })
  await expect.poll(readTotals).toContain('=SUMIF(')
  await expect.poll(async () => (await readTotals()).match(/a result of what/g)?.length).toBe(2)
  await ask(page, 'go_to_range', { range: '요약!A2:B3' })
  expect(await read(page, 'get_sheet_selection')).toContain('a result of what the user hides')
  const chain = { op: 'set_formula', sheet: '매출', address: 'H20', formula: '=요약!B2' }
  expect(await read(page, 'apply_sheet_ops', { ops: [chain] })).toContain('a result of what')
})

const workbookWithStoredResults = () => {
  const parts = unzipSync(workbookThatHides())
  const cells: Record<number, string> = {
    4: '<c r="J4"><f t="array" ref="J4:J6">C4:C6</f><v>7001</v></c><c r="K4"><f t="array" ref="k4:k6">C7:C9</f><v>8001</v></c><c r="M4"><f>Hidden_total*1</f><v>7006</v></c>',
    5: '<c r="J5"><v>7002</v></c><c r="K5"><v>8002</v></c><c r="L5"><f>Hidden_by_text*1</f><v>7003</v></c>',
    6: '<c r="J6"><v>7004</v></c><c r="K6"><v>8003</v></c><c r="L6"><f>J5+1</f><v>7005</v></c>',
  }
  let sheet = strFromU8(parts['xl/worksheets/sheet1.xml']!)
  for (const [row, added] of Object.entries(cells))
    sheet = sheet.replace(new RegExp(`(<row r="${row}"[^>]*>.*?)</row>`, 's'), `$1${added}</row>`)
  parts['xl/worksheets/sheet1.xml'] = strToU8(sheet)
  const name =
    '<definedName name="Hidden_by_text">INDIRECT("매출!C5")</definedName>' +
    '<definedName name="Hidden_total">매출!$C$5</definedName>'
  const workbook = strFromU8(parts['xl/workbook.xml']!)
  parts['xl/workbook.xml'] = strToU8(
    workbook.includes('<definedNames>')
      ? workbook.replace('<definedNames>', `<definedNames>${name}`)
      : workbook.replace('</sheets>', `</sheets><definedNames>${name}</definedNames>`),
  )
  return Buffer.from(zipSync(parts))
}

test('excel: a stored result without its formula does not show an agent what is hidden', async ({
  page,
  baseURL,
}) => {
  const frame = await open(page, baseURL!, 'excel', {}, workbookWithStoredResults())
  const addresses = ['J4', 'J5', 'J6', 'L5', 'L6', 'M4', 'K4', 'K5', 'K6']
  const results = async () => {
    const { cells } = JSON.parse(await read(page, 'read_sheet', { sheet: '매출', addresses }))
    return addresses.map((address) => cells[address].value)
  }
  const withheld = '{{a result of what the user hides}}'
  await expect.poll(results).toEqual([...Array(6).fill(withheld), 8001, 8002, 8003])
  await ask(page, 'go_to_range', { range: 'J4:L6' })
  expect(await read(page, 'get_sheet_selection')).not.toMatch(/700\d/)
  const copy = { op: 'copy_range', sheet: '매출', source: 'J4:J6', target: 'N4' }
  expect(await refusal(page, 'apply_sheet_ops', { ops: [copy] })).toContain('Write the formulas')

  const apply = (op: object) => ({ ops: [{ sheet: '매출', ...op }] })
  for (const op of [
    { op: 'set_cell', address: 'J4', value: 0 },
    { op: 'set_cell', address: 'L5', value: 7003 },
    { op: 'find_replace', range: 'J4:L6', find: '7', replace: '8' },
  ])
    expect(await refusal(page, 'apply_sheet_ops', apply(op))).toContain('a result of what')
  await ask(page, 'apply_sheet_ops', apply({ op: 'set_cell', address: 'K5', value: 8002 }))
  await ask(page, 'apply_sheet_ops', apply({ op: 'set_col_width', column: 'M', widthPx: 90 }))

  await ask(page, 'go_to_range', { range: 'J4' })
  await EDITORS.excel.ready(frame).focus()
  await page.keyboard.type('12')
  await page.keyboard.press('Enter')
  await expect.poll(() => read(page, 'get_sheet_selection')).toContain('"range":"J5"')
  expect(await results()).toEqual([...Array(6).fill(withheld), 8001, 8002, 8003])
  await press(page, 'z')
  await expect.poll(results).toEqual([...Array(6).fill(withheld), 8001, 8002, 8003])

  await ask(page, 'go_to_range', { range: 'A2' })
  await EDITORS.excel.ready(frame).click({ position: { x: 15, y: 52 }, button: 'right' })
  await frame.getByText('Delete Selected Row').click()
  await expect
    .poll(() => read(page, 'read_sheet', { sheet: '매출', addresses: ['J3', 'J4', 'J5', 'L4'] }))
    .toMatch(/^(?!.*700\d).*(a result of what.*){4}$/)
})

test('excel: results beside the array formula that a person types do not show what is hidden', async ({
  page,
  baseURL,
}) => {
  const frame = await open(page, baseURL!, 'excel', {}, workbookThatHides())
  await expect.poll(() => cellsNear(page, 'C', 5)).toContain('{{sales}}')
  await ask(page, 'go_to_range', { range: '매출!N4' })
  await EDITORS.excel.ready(frame).focus()
  await page.keyboard.type('=C4:C6')
  await page.keyboard.press('Enter')
  const spilled = () => read(page, 'read_sheet', { sheet: '매출', addresses: ['N4', 'N5', 'N6'] })
  await expect.poll(async () => (await spilled()).match(/a result of what/g)?.length).toBe(3)
  expect(await spilled()).not.toContain(HIDDEN_VALUE)
})

test('excel: no result of a workbook too large to load whole reaches an agent while something is hidden', async ({
  page,
  baseURL,
}) => {
  const parts = unzipSync(workbookThatHides())
  const row = (number: number) =>
    `<row r="${number}"><c r="A${number}"><v>1</v></c><c r="C${number}"><f>A${number}+4</f><v>5</v></c></row>`
  const rows = Array.from({ length: 60_000 }, (_, index) => row(index + 1)).join('')
  const sheet = strFromU8(parts['xl/worksheets/sheet1.xml']!)
  parts['xl/worksheets/sheet1.xml'] = strToU8(
    `${sheet.slice(0, sheet.indexOf('<worksheet'))}<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rows}</sheetData></worksheet>`,
  )
  const workbook = strFromU8(parts['xl/workbook.xml']!)
  parts['xl/workbook.xml'] = strToU8(workbook.replace(/<calcPr[^>]*\/>/, ''))
  await open(page, baseURL!, 'excel', {}, Buffer.from(zipSync(parts)))
  const cells = async () =>
    JSON.parse(await read(page, 'read_sheet', { sheet: '매출', addresses: ['A6', 'C5', 'C6'] }))
      .cells
  await expect.poll(cells).toEqual({
    A6: { value: 1 },
    C5: { value: '{{sales}}' },
    C6: { value: '{{a result of what the user hides}}' },
  })
})

test('excel: an agent waits while the person names what to hide', async ({ page, baseURL }) => {
  const frame = await open(page, baseURL!, 'excel', KOREAN)
  const position = { x: 130, y: 97 }
  await EDITORS.excel.ready(frame).click({ position })
  await EDITORS.excel.ready(frame).click({ position, button: 'right' })
  await frame.getByText(HIDE_FROM_AI, { exact: true }).click()
  await expect(frame.getByRole('dialog')).toBeVisible()
  const insert = { op: 'insert_rows', sheet: '매출', row: 2, count: 1 }
  expect(await refusal(page, 'apply_sheet_ops', { ops: [insert] })).toContain('about to hide')
  await page.keyboard.press('Escape')
  await expect.poll(() => refusal(page, 'apply_sheet_ops', { ops: [insert] })).toBe('not refused')
})

test('excel: a whole row and a cell outside of the sheet', async ({ page, baseURL }) => {
  const frame = await open(page, baseURL!, 'excel')
  await EDITORS.excel.ready(frame).click({ position: { x: 15, y: 97 } })
  await expect.poll(() => refusal(page, 'get_sheet_selection')).toBe('not refused')
  expect(await read(page, 'get_sheet_selection')).toMatch(/"range":"(\d+):\1"/)
  expect(await refusal(page, 'go_to_range', { range: 'ZZ99999' })).toContain('outside of the sheet')
  const picture = {
    op: 'add_image',
    sheet: '매출',
    path: 'https://example.com/a.png',
    anchorCell: 'H1',
  }
  expect(await refusal(page, 'apply_sheet_ops', { ops: [picture] })).toContain('Ask the user')
})

test('powerpoint: words and a picture that the person hides are marked in the file and kept from an agent', async ({
  page,
  baseURL,
}) => {
  const frame = await open(page, baseURL!, 'powerpoint', KOREAN)
  const words = '사업 계획'
  const { width, height } = (await slideOf(frame).boundingBox())!
  const title = { x: width / 2, y: height * 0.38 }
  await slideOf(frame).dblclick({ position: title })
  const text = frame.locator('.slide-text-editor')
  await expect(text).toBeFocused()
  await page.keyboard.press('ControlOrMeta+a')
  await text.click({ button: 'right' })
  await frame.locator('.ctx-menu').getByRole('button', { name: HIDE_FROM_AI }).click()
  await confirmHidingIn(frame, '제목')
  await expect(text.locator('[data-redact]').first()).toBeVisible()
  expect(await refusal(page, 'read_deck')).toContain('the user is hiding text')
  await page.keyboard.press('Escape')
  await expect(text).toHaveCount(0)

  const hidden = (await deckOf(page)).slides[0]!.elements[0]!
  expect(hidden.text).toBe('{{제목}}')
  expect(await readAll(page, 'powerpoint')).not.toContain(words)
  const target = { slide: 0, el: hidden.id }
  const apply = (op: object, dryRun = false) =>
    refusal(page, 'apply_slide_ops', { ops: [op], dryRun })
  const right = await apply({ op: 'findReplace', find: '사업', replace: 'x' }, true)
  expect(right).toContain('it is not searched')
  expect(await apply({ op: 'findReplace', find: '비행기', replace: 'x' }, true)).toBe(right)
  for (const op of [
    { op: 'setText', target, paragraphs: [{ runs: [{ text: 'x' }] }] },
    { op: 'setRedaction', target, label: null },
    { op: 'deleteElement', target },
    { op: 'deleteSlide', target: { slide: 0 } },
  ])
    expect(await apply(op), op.op).toMatch(/hides something|only the user decides/)
  await ask(page, 'apply_slide_ops', {
    ops: [{ op: 'setFont', target, font: { bold: true } }],
  })
  await ask(page, 'apply_slide_ops', { ops: [{ op: 'duplicateSlide', target: { slide: 0 } }] })
  const deck = await deckOf(page)
  expect(deck.slides[1]!.elements[0]!.text).toBe('{{제목}}')
  expect(JSON.stringify(deck)).not.toContain(words)

  const saved = strFromU8(unzipSync(await save(page))['ppt/slides/slide1.xml']!)
  expect(saved).toMatch(new RegExp(`<go:redact label="제목"/>.*<a:t>${words}</a:t>`, 's'))
})

const confirmHidingIn = (frame: FrameLocator, placeholder: string) =>
  confirmHiding(frame as unknown as Page, placeholder)

test('word: a person goes on typing while an agent works, and both keep everything', async ({
  page,
  baseURL,
}) => {
  const frame = await open(page, baseURL!, 'word')
  const paragraph = frame.locator('.doc-page p', { hasText: '작성 윤가온' })
  await paragraph.click()
  await page.keyboard.press('End')
  const sentence = ' the person types this without a pause'
  const typing = page.keyboard.type(sentence, { delay: 25 })
  for (let nth = 0; nth < 4; nth++)
    await expect(async () => {
      await ask(page, 'read_document')
      await changes.word(page, `agent ${nth}`)
    }).toPass({ intervals: [10] })
  await typing
  await expect(paragraph).toContainText(sentence)
  const all = await readAll(page, 'word')
  for (let nth = 0; nth < 4; nth++) expect(all).toContain(`agent ${nth}`)
})

test('excel: a person goes on typing while an agent works, and both keep everything', async ({
  page,
  baseURL,
}) => {
  const frame = await open(page, baseURL!, 'excel')
  await ask(page, 'go_to_range', { range: 'H1' })
  await EDITORS.excel.ready(frame).focus()
  const byPerson = ['11', '22', '33', '44', '55', '66']
  const typing = (async () => {
    for (const number of byPerson) {
      await page.keyboard.type(number, { delay: 25 })
      await page.keyboard.press('Enter')
    }
  })()
  const byAgent = ['J1', 'J2', 'J3', 'J4']
  for (const address of byAgent)
    await expect
      .poll(async () => {
        const op = { op: 'set_cell', sheet: '매출', address, value: `agent ${address}` }
        const answer = await refusal(page, 'apply_sheet_ops', { ops: [op] })
        if (answer === 'not refused') return true
        expect(answer).toContain('the user is typing in a cell')
        return false
      })
      .toBe(true)
  await typing
  const addresses = ['H1', 'H2', 'H3', 'H4', 'H5', 'H6', ...byAgent]
  const { cells } = (await ask(page, 'read_sheet', { addresses })) as unknown as {
    cells: Record<string, { value: unknown }>
  }
  expect(addresses.map((address) => cells[address]!.value)).toEqual([
    ...byPerson.map(Number),
    ...byAgent.map((address) => `agent ${address}`),
  ])

  await page.keyboard.type('half a')
  const waits = await refusal(page, 'undo_sheet')
  expect(waits).toContain('the user is typing in a cell')
  expect(await refusal(page, 'go_to_range', { range: 'A1' })).toBe(waits)
  await page.keyboard.type(' word')
  await page.keyboard.press('Enter')
  await expect.poll(() => read(page, 'read_sheet', { addresses: ['H7'] })).toContain('half a word')
})

test('excel: the next number of the person lands where they were, whatever the agent changes', async ({
  page,
  baseURL,
}) => {
  const frame = await open(page, baseURL!, 'excel')
  const at = { sheet: '매출' }
  const changesAround: [change: object, cell: string][] = [
    [{ op: 'insert_rows', ...at, row: 40, count: 1 }, 'H5'],
    [{ op: 'insert_rows', ...at, row: 2, count: 2 }, 'H7'],
    [{ op: 'delete_rows', ...at, row: 3, count: 1 }, 'H4'],
    [{ op: 'insert_cols', ...at, column: 'H', count: 1 }, 'I5'],
    [{ op: 'delete_cols', ...at, column: 'G', count: 1 }, 'G5'],
    [{ op: 'set_rows_hidden', ...at, row: 2, count: 3, hidden: true }, 'H5'],
    [{ op: 'set_cols_hidden', ...at, column: 'D', count: 1, hidden: true }, 'H5'],
    [{ op: 'add_sheet', name: 'New' }, 'H5'],
    [{ op: 'duplicate_sheet', sheet: '요약', name: 'Copy' }, 'H5'],
    [{ op: 'set_cell', sheet: '요약', address: 'H20', value: 'x' }, 'H5'],
  ]
  const placeOfUser = async () => {
    const { sheet, range } = (await ask(page, 'get_sheet_selection')) as unknown as {
      sheet: string
      range: string
    }
    return `${sheet}!${range}`
  }
  await ask(page, 'go_to_range', { range: 'H5', ...at })
  for (const [change, cell] of changesAround) {
    await ask(page, 'apply_sheet_ops', { ops: [change] })
    expect(await placeOfUser(), JSON.stringify(change)).toBe(`매출!${cell}`)
    if ('name' in change)
      expect(JSON.stringify(await ask(page, 'read_sheet'))).toContain(`"name":"${change.name}"`)
    await ask(page, 'undo_sheet')
    expect(await placeOfUser(), `undo of ${JSON.stringify(change)}`).toBe('매출!H5')
  }
  const copyOfTable = { op: 'duplicate_sheet', ...at, name: 'Copy' }
  expect(await refusal(page, 'apply_sheet_ops', { ops: [copyOfTable] })).toContain(
    'cannot be copied',
  )
  expect(await read(page, 'read_sheet')).not.toContain('Copy')
  await ask(page, 'go_to_range', { range: 'H5:H7', ...at })
  const deletion = { op: 'delete_rows', ...at, row: 6, count: 3 }
  await ask(page, 'apply_sheet_ops', { ops: [deletion] })
  expect(await placeOfUser()).toBe('매출!H5')
  await ask(page, 'undo_sheet')
  await ask(page, 'go_to_range', { range: 'H5', ...at })
  await ask(page, 'apply_sheet_ops', { ops: [changesAround[5]![0]] })
  await EDITORS.excel.ready(frame).focus()
  await page.keyboard.type('111')
  await page.keyboard.press('Enter')
  await expect.poll(() => read(page, 'read_sheet', { addresses: ['H5'] })).toContain('111')
})

test('powerpoint: an agent waits while a person types on a slide, and both keep everything', async ({
  page,
  baseURL,
}) => {
  const frame = await open(page, baseURL!, 'powerpoint')
  await EDITORS.powerpoint.type(page, frame, 'by the person ')
  expect(await refusal(page, 'undo_deck')).toContain('the user is typing')
  expect(await refusal(page, 'go_to_slide', { slide: 1 })).toContain('the user is typing')
  await expect(changes.powerpoint(page, BY_AGENT)).rejects.toThrow('the user is typing')
  await expect(frame.locator('.slide-text-editor')).toContainText('by the person ')
  await page.keyboard.press('Escape')
  await changes.powerpoint(page, BY_AGENT)
  const all = await readAll(page, 'powerpoint')
  expect(all).toContain('by the person ')
  expect(all).toContain(BY_AGENT)
})

test('powerpoint: an agent works on a presentation that was never saved', async ({
  page,
  baseURL,
}) => {
  await visit(page)
  await embed(page, baseURL!, 'powerpoint', 'new', { agents: true })
  expect(await outcome(page)).toBe('opened')
  expect(await ask(page, 'get_deck_selection')).toMatchObject({ slide: 0 })
  await ask(page, 'apply_slide_ops', { ops: [{ op: 'addBlankSlide', target: { slide: 0 } }] })
  await ask(page, 'go_to_slide', { slide: 1 })
  expect(await ask(page, 'get_deck_selection')).toMatchObject({ slide: 1 })
  await ask(page, 'undo_deck')
  expect((await deckOf(page)).slides).toHaveLength(1)
})

test('word: an agent undoes a picture that it put where the person is', async ({
  page,
  baseURL,
}) => {
  const frame = await open(page, baseURL!, 'word')
  await frame.locator('.doc-page p').first().click()
  const pictures = frame.locator('.doc-page img')
  const before = await pictures.count()
  const png = unzipSync(EDITORS.word.file)['word/media/image1.png']!
  const dataUrl = `data:image/png;base64,${Buffer.from(png).toString('base64')}`
  await ask(page, 'insert_picture_at_selection', { dataUrl })
  await expect(pictures).toHaveCount(before + 1)
  await ask(page, 'undo_document')
  await expect(pictures).toHaveCount(before)
  await ask(page, 'read_document')
  await ask(page, 'insert_picture', { url: dataUrl, afterBlockIndex: 0 })
  await expect(pictures).toHaveCount(before + 1)
  await ask(page, 'undo_document')
  await expect(pictures).toHaveCount(before)
})

const wordsIn = (bytes: Buffer) =>
  strFromU8(unzipSync(bytes)['word/document.xml']!).replace(/<[^>]*>/g, '')
const tracksChanges = (bytes: Buffer) =>
  strFromU8(unzipSync(bytes)['word/settings.xml']!).includes('<w:trackRevisions')
const reported = (page: Page) => page.evaluate(() => window.unsaved)
const openReviewTab = (frame: FrameLocator) =>
  frame.getByRole('button', { name: 'Review', exact: true }).click()
const trackChanges = (frame: FrameLocator) =>
  frame
    .locator('button.rb-big', { hasText: /^Track Changes$/ })
    .first()
    .click()

test('word: the application hears that an agent saved, and that the person undid it after', async ({
  page,
  baseURL,
}) => {
  const frame = await open(page, baseURL!, 'word')
  await changes.word(page, BY_AGENT)
  await expect.poll(() => reported(page)).toEqual([true])
  await ask(page, 'save_document')
  await expect.poll(() => reported(page)).toEqual([true, false])
  await expect(frame.locator('.status-msg')).toHaveText(/^\s*—\s*Saved$/)
  expect(await asksBeforeLeaving(page)).toBe(false)

  await frame.locator('.doc-page p').first().click()
  await press(page, 'z')
  await expect.poll(() => reported(page)).toEqual([true, false, true])
  expect(changedParts(EDITORS.word.file, await save(page, 2)).changed).toEqual([])
  await expect.poll(() => reported(page)).toEqual([true, false, true, false])
})

test('word: a setting that an agent saved is saved, and is still in the next file', async ({
  page,
  baseURL,
}) => {
  const frame = await open(page, baseURL!, 'word')
  await openReviewTab(frame)
  await trackChanges(frame)
  await expect.poll(() => reported(page)).toEqual([true])
  await ask(page, 'save_document')
  await expect.poll(() => reported(page)).toEqual([true, false])

  await EDITORS.word.type(page, frame, 'typed later ')
  await expect.poll(() => reported(page)).toEqual([true, false, true])
  await save(page, 2)
  await expect.poll(() => reported(page)).toEqual([true, false, true, false])
  const files = (await received(page)).map(({ bytes }) => bytes)
  expect(files.map(tracksChanges)).toEqual([true, true])
  expect(files.map((bytes) => wordsIn(bytes).includes('typed later'))).toEqual([false, true])
})

for (const [what, edit, isIn] of [
  [
    'text that the person types',
    (page: Page, frame: FrameLocator) => EDITORS.word.type(page, frame, 'typed meanwhile '),
    (bytes: Buffer) => wordsIn(bytes).includes('typed meanwhile'),
  ],
  [
    'a setting that the person changes',
    async (_page: Page, frame: FrameLocator) => {
      await openReviewTab(frame)
      await trackChanges(frame)
    },
    tracksChanges,
  ],
] as const)
  test(`word: ${what} while the application stores the file of an agent stays unsaved`, async ({
    page,
    baseURL,
  }) => {
    const frame = await open(page, baseURL!, 'word')
    await changes.word(page, BY_AGENT)
    const asked = untilAskedToStoreWithoutAnswering(page)
    const saving = ask(page, 'save_document')
    await asked
    await edit(page, frame)
    await accept(page)
    await page.evaluate(() => window.finishStoring())
    await saving
    await expect(frame.locator('.status-msg')).toHaveText(/^\s*—\s*Saved$/)
    expect(await asksBeforeLeaving(page)).toBe(true)
    await expect(frame.getByRole('button', { name: /^Save ?\(/ })).toBeEnabled()

    await save(page, 2)
    await expect.poll(() => reported(page)).toEqual([true, false])
    expect((await received(page)).map(({ bytes }) => isIn(bytes))).toEqual([false, true])
  })

test('word: a setting that is back to what an agent saved, but not in the file since, stays unsaved', async ({
  page,
  baseURL,
}) => {
  const frame = await open(page, baseURL!, 'word')
  await openReviewTab(frame)
  await trackChanges(frame)
  await ask(page, 'save_document')
  await expect.poll(() => reported(page)).toEqual([true, false])
  await trackChanges(frame)
  await expect.poll(() => reported(page)).toEqual([true, false, true])
  const asked = untilAskedToStoreWithoutAnswering(page)
  await press(page, 's')
  await asked
  await trackChanges(frame)
  expect(await asksBeforeLeaving(page)).toBe(true)
  await accept(page)
  await page.evaluate(() => window.finishStoring())
  await expect.poll(async () => (await received(page)).length).toBe(2)
  expect(await asksBeforeLeaving(page)).toBe(true)

  await save(page, 3)
  await expect.poll(() => reported(page)).toEqual([true, false, true, false])
  expect((await received(page)).map(({ bytes }) => tracksChanges(bytes))).toEqual([
    true,
    false,
    true,
  ])
})

test('word: a watermark that an agent saved and the person undid is unsaved, also after a refused save', async ({
  page,
  baseURL,
}) => {
  const frame = await open(page, baseURL!, 'word')
  await frame.locator('.doc-page p').first().click()
  await sendMenuCommand(page, 'watermark', 'CONFIDENTIAL')
  await expect.poll(() => reported(page)).toEqual([true])
  await ask(page, 'save_document')
  await expect.poll(() => reported(page)).toEqual([true, false])

  await press(page, 'z')
  await expect.poll(() => reported(page)).toEqual([true, false, true])
  await refuseWith(page, 'The shelf is full')
  await press(page, 's')
  await expect(frame.getByText(/The shelf is full/).first()).toBeVisible()
  expect(await asksBeforeLeaving(page)).toBe(true)

  await accept(page)
  const withoutWatermark = await save(page, 2)
  await expect.poll(() => reported(page)).toEqual([true, false, true, false])
  const [withWatermark] = await received(page)
  expect(changedParts(EDITORS.word.file, withWatermark!.bytes).changed).not.toEqual([])
  expect(changedParts(EDITORS.word.file, withoutWatermark).changed).toEqual([])
})

test('word: a setting that the person takes back while an agent saves it stays unsaved', async ({
  page,
  baseURL,
}) => {
  await open(page, baseURL!, 'word')
  const hidesGrammar = (bytes: Buffer) =>
    strFromU8(unzipSync(bytes)['word/settings.xml']!).includes('<w:hideGrammaticalErrors')
  await sendMenuCommand(page, 'tools-hide-grammar')
  await expect.poll(() => reported(page)).toEqual([true])
  const asked = untilAskedToStoreWithoutAnswering(page)
  const saving = ask(page, 'save_document')
  await asked
  await sendMenuCommand(page, 'tools-hide-grammar')
  expect(await asksBeforeLeaving(page)).toBe(true)
  await accept(page)
  await page.evaluate(() => window.finishStoring())
  await saving
  expect(await asksBeforeLeaving(page)).toBe(true)

  await save(page, 2)
  await expect.poll(() => reported(page)).toEqual([true, false])
  expect((await received(page)).map(({ bytes }) => hidesGrammar(bytes))).toEqual([true, false])
})

test('word: a setting that is back to what an agent saved is saved after a refused save', async ({
  page,
  baseURL,
}) => {
  const frame = await open(page, baseURL!, 'word')
  await openReviewTab(frame)
  await trackChanges(frame)
  await ask(page, 'save_document')
  await expect.poll(() => reported(page)).toEqual([true, false])
  await trackChanges(frame)
  await expect.poll(() => reported(page)).toEqual([true, false, true])
  await refuseWith(page, 'The shelf is full')
  await press(page, 's')
  await expect(frame.getByText(/The shelf is full/).first()).toBeVisible()
  expect(await asksBeforeLeaving(page)).toBe(true)
  await trackChanges(frame)
  await expect.poll(() => reported(page)).toEqual([true, false, true, false])
})

test('word: a save that the person asks for while an agent saves the same writes no second file and keeps the history', async ({
  page,
  baseURL,
}) => {
  const frame = await open(page, baseURL!, 'word')
  await openReviewTab(frame)
  await trackChanges(frame)
  await changes.word(page, BY_AGENT)
  await expect.poll(() => reported(page)).toEqual([true])
  const asked = untilAskedToStoreWithoutAnswering(page)
  const saving = ask(page, 'save_document')
  await asked
  await page.locator('iframe').focus()
  await press(page, 's')
  await accept(page)
  await page.evaluate(() => window.finishStoring())
  await saving
  await expect.poll(() => reported(page)).toEqual([true, false])
  await ask(page, 'undo_document')
  await save(page, 2)
})

test('word: a second shortcut that the person adds to the document while an agent saves the first stays unsaved', async ({
  page,
  baseURL,
}) => {
  const frame = await open(page, baseURL!, 'word')
  const assignInDocument = async (command: string, key: string) => {
    await sendMenuCommand(page, 'tools-customize-keyboard')
    const dialog = frame.locator('.modal-customize-keyboard')
    await dialog.locator('.ck-save-in select').selectOption('document')
    await dialog.locator('.ck-search').fill(command)
    await dialog.locator(`[data-command=${command}]`).click()
    await dialog.locator('.ck-press').press(key)
    await dialog.getByRole('button', { name: 'Assign' }).click()
    await dialog.getByRole('button', { name: 'OK' }).click()
  }
  await assignInDocument('bold', 'Control+Alt+j')
  const asked = untilAskedToStoreWithoutAnswering(page)
  const saving = ask(page, 'save_document')
  await asked
  await assignInDocument('italic', 'Control+Alt+k')
  await accept(page)
  await page.evaluate(() => window.finishStoring())
  await saving
  expect(await asksBeforeLeaving(page)).toBe(true)

  await save(page, 2)
  await expect.poll(() => reported(page)).toEqual([true, false])
  const keys = (await received(page)).map(
    ({ bytes }) =>
      strFromU8(unzipSync(bytes)['word/customizations.xml']!).split('<wne:keymap ').length - 1,
  )
  expect(keys).toEqual([1, 2])
})

test('word: with AutoSave on, the save of an agent is shown as on the desktop', async ({
  page,
  baseURL,
}) => {
  const frame = await open(page, baseURL!, 'word', { autoSave: true })
  await changes.word(page, BY_AGENT)
  await expect.poll(() => reported(page)).toEqual([true])
  await ask(page, 'save_document')
  await expect(frame.locator('.status-msg')).toHaveText(/AutoSaved \(/)
  await expect.poll(() => reported(page)).toEqual([true, false])
})
