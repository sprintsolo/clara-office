import { readFileSync } from 'node:fs'
import { expect, test, type FrameLocator, type Page } from '@playwright/test'
import { strFromU8, unzipSync } from 'fflate'
import type { AgentTool } from '../../embed/agent-tools'
import type { EditorName, EditorSettings } from '../../embed/embed'
import { EDITORS, embed, NAMES, outcome, press, received, SHEET, visit } from './application'
import { changedParts, confirmHiding, HIDE_FROM_AI } from './editor'

const AS_ESM = 'data:text/javascript,'
const toolsFile = readFileSync(new URL('../../dist/agent-tools.js', import.meta.url), 'utf8')
const { agentTools } = (await import(AS_ESM + encodeURIComponent(toolsFile))) as {
  agentTools: Record<EditorName, AgentTool[]>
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
  editor: EditorName,
  settings: Partial<EditorSettings> = {},
): Promise<FrameLocator> {
  await visit(page)
  const { name, file, ready } = EDITORS[editor]
  const frame = await embed(
    page,
    baseURL,
    editor,
    { name, bytes: file },
    {
      agents: true,
      ...settings,
    },
  )
  expect(await outcome(page)).toBe('opened')
  await expect(ready(frame)).toBeVisible()
  return frame
}
async function save(page: Page) {
  await page.locator('iframe').focus()
  await press(page, 's')
  await expect.poll(async () => (await received(page)).length).toBeGreaterThan(0)
  return (await received(page)).at(-1)!.bytes
}

type Shown = Record<'read' | 'undo' | 'select' | 'goTo' | 'save', string>
const NAMED: Record<EditorName, Shown> = {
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
const readAll = (page: Page, editor: EditorName) =>
  read(page, NAMED[editor].read, editor === 'excel' ? { addresses: CELLS } : {})

interface Deck {
  slides: { elements: { id: string; type: string; text?: string }[] }[]
}
const deckOf = async (page: Page) => (await ask(page, 'read_deck')) as unknown as Deck
const changes: Record<EditorName, (page: Page, text: string) => Promise<Answer>> = {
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

const slideOf = (frame: FrameLocator) => frame.locator('.stage-wrap canvas').last()
const finishTyping = async (page: Page, editor: EditorName) => {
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
      await frame.locator('.doc-page p', { hasText: '새들녘유통' }).click({ clickCount: 3 })
      await expect
        .poll(() => ask(page, select))
        .toMatchObject({ blocks: [1, 1], collapsed: false, text: /^새들녘유통 물류기획팀/ })
    } else if (editor === 'excel') {
      await EDITORS.excel.ready(frame).click({ position: { x: 110, y: 97 } })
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
  ).toContain('would delete it')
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
  const position = { x: 110, y: 97 }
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
  const paragraph = frame.locator('.doc-page p', { hasText: '새들녘유통' })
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
