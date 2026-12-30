import { parseDocx } from '@genoffice/docx-engine'
import { describe, expect, test } from 'vitest'
import type { Edit, EditAnswer } from '../contract'
import { withPart } from './decks'
import {
  blank,
  documentOf,
  on,
  paragraph,
  pictureOf,
  report,
  reviewed,
  run,
  sheet,
  table,
} from './documents'
import { bytesOf, xmlOf } from './library'
import { documentIn, openSession } from './session'

const { edit, read } = openSession()
const contentOf = async (file: Uint8Array) => documentIn(await read(file))
const textsOf = async (file: Uint8Array) => (await contentOf(file)).blocks.map(({ text }) => text)
const changesOf = (answer: EditAnswer) => {
  if (answer.status !== 'done') throw new Error(JSON.stringify(answer))
  return answer.changes
}
const insert = (afterBlockIndex: unknown, text: string, as?: string): Edit => ({
  op: 'insert_content',
  afterBlockIndex,
  html: `<p>${text}</p>`,
  ...(as && { as }),
})
const replace = (start: number, end: number, text: string, as?: string): Edit => ({
  op: 'replace_blocks',
  startBlockIndex: start,
  endBlockIndex: end,
  html: `<p>${text}</p>`,
  ...(as && { as }),
})

const MOVES: Edit[] = [
  insert(1, 'Inserted', 'inserted'),
  on('deleteBlocks', 4),
  replace(9, 10, 'Replaced', 'replaced'),
  { op: 'moveBlocks', blockIndexes: [20, 23], afterBlockIndex: -1 },
  insert(23, 'Behind the one that moved'),
]

describe('a place means the first file', () => {
  test('for every paragraph that is left, after paragraphs came, went, moved and were replaced', async () => {
    const { blocks } = await contentOf(report)
    const left = blocks.flatMap(({ type, text }, index) =>
      type === 'paragraph' && text && ![4, 9, 10].includes(index) ? [index] : [],
    )
    const comments = left.map((block) => ({
      op: 'add_comment',
      blockIndex: block,
      comment: `about ${block}`,
    }))
    const answer = await edit(report, [...MOVES, ...comments])
    const after = await contentOf(bytesOf(answer))
    const seen = after.comments.map(({ text, block }) => [text, after.blocks[block!]!.text])
    expect(seen).toEqual(left.map((block) => [`about ${block}`, blocks[block]!.text]))
    const changes = changesOf(answer)
    for (const [index, block] of left.entries()) {
      const now = after.comments[index]!.block
      expect(changes).toContainEqual({
        edit: MOVES.length + index,
        before: { block },
        after: { block: now },
      })
    }
  })

  test('for what the edits made, moved and took away', async () => {
    const before = await textsOf(report)
    const answer = await edit(report, [
      ...MOVES,
      { ...on('setHeadingLevel', { created: 'inserted' }), level: 3 },
      { ...on('setHeadingLevel', { created: 'replaced' }), level: 4 },
      insert({ created: 'replaced' }, 'Behind the replaced one'),
    ])
    const after = await textsOf(bytesOf(answer))
    expect(after).toEqual([
      before[20],
      before[23],
      'Behind the one that moved',
      ...before.slice(0, 2),
      'Inserted',
      ...before.slice(2, 4),
      ...before.slice(5, 9),
      'Replaced',
      'Behind the replaced one',
      ...before.slice(11, 20),
      ...before.slice(21, 23),
      ...before.slice(24),
    ])
    const inserted = { block: after.indexOf('Inserted') }
    const replaced = { block: after.indexOf('Replaced') }
    const changes = changesOf(answer)
    expect(changes).toEqual(
      expect.arrayContaining([
        { edit: 0, before: null, after: inserted },
        { edit: 1, before: { block: 4 }, after: null },
        { edit: 2, before: { block: 9 }, after: null },
        { edit: 2, before: { block: 10 }, after: null },
        { edit: 2, before: null, after: replaced },
        { edit: 3, before: { block: 20 }, after: { block: 0 } },
        { edit: 3, before: { block: 23 }, after: { block: 1 } },
        { edit: 5, before: null, after: inserted },
        { edit: 6, before: null, after: replaced },
      ]),
    )
    const { blocks } = await contentOf(bytesOf(answer))
    expect(blocks[inserted.block]).toMatchObject({ type: 'heading', level: 3 })
    expect(blocks[replaced.block]).toMatchObject({ type: 'heading', level: 4 })
  })

  test('for rows and columns, after others came and went', async () => {
    const { blocks } = await contentOf(report)
    const cells = blocks[19]!.table!.cells
    const paint = (row: unknown, col: unknown, fill: string): Edit => ({
      ...on('setTableCellFormat', 19),
      range: { row, col },
      fill,
    })
    const answer = await edit(report, [
      insert(2, 'Above'),
      { ...on('insertTableRow', 19), row: 0, as: 'row' },
      { ...on('insertTableRow', 19), row: 0 },
      { ...on('deleteTableRow', 19), row: 1 },
      { ...on('insertTableColumn', 19), col: 0, as: 'col' },
      { ...on('deleteTableColumn', 19), col: 2 },
      paint(4, 3, '#FF0000'),
      paint({ created: 'row' }, 1, '#00FF00'),
      paint(4, { created: 'col' }, '#0000FF'),
    ])
    expect(changesOf(answer)).toEqual(
      expect.arrayContaining([
        { edit: 3, before: { block: 19, row: 1 }, after: null },
        { edit: 4, before: null, after: { block: 20, col: 1 } },
        { edit: 5, before: { block: 19, col: 2 }, after: null },
        { edit: 6, before: { block: 19, row: 4, col: 3 }, after: { block: 20, row: 5, col: 3 } },
      ]),
    )
    const table = (await parseDocx(bytesOf(answer))).blocks[20]!.originalXml!
    const rows = table.split('<w:tr>').length > 1 ? table.split(/<w:tr[ >]/) : []
    const painted = rows.slice(1).map((row) =>
      row
        .split(/<w:tc[ >]/)
        .slice(1)
        .map((cell) => /w:fill="(FF0000|00FF00|0000FF)"/.exec(cell)?.[1]),
    )
    expect(painted[5]![3]).toBe('FF0000')
    expect(painted[5]![1]).toBe('0000FF')
    expect(painted.flat().filter(Boolean)).toHaveLength(3)
    expect(painted.findIndex((row) => row[2] === '00FF00')).toBeGreaterThan(0)
    expect(table).toContain(cells[4]![3])
  })
})

describe('an edit of what is gone fails and names both edits', () => {
  const bold = { bold: true }
  test.each<[string, Uint8Array, Edit[], object]>([
    ['deleted', report, [on('deleteBlocks', 4), { ...on('setFont', 4), ...bold }], { block: 4 }],
    ['replaced', report, [replace(3, 4, 'Other'), { ...on('setFont', 4), ...bold }], { block: 4 }],
    [
      'an anchor that was deleted',
      report,
      [on('deleteBlocks', 4), insert(4, 'Behind')],
      { block: 4 },
    ],
    [
      'a row that was deleted',
      report,
      [
        { ...on('deleteTableRow', 19), row: 2 },
        { ...on('setTableCellFormat', 19), range: { row: 2, col: 0 }, fill: '#FF0000' },
      ],
      { block: 19 },
    ],
    [
      'a comment that was deleted',
      reviewed,
      [
        { op: 'delete_comment', id: '2' },
        { op: 'reply_comment', parentId: '2', text: 'x' },
      ],
      { part: 'word/comments.xml', id: '2' },
    ],
    [
      'a note that was deleted',
      report,
      [
        { op: 'delete_note', kind: 'footnote', id: '1' },
        { op: 'edit_note', kind: 'footnote', id: '1', find: '오배송률', replace: 'x' },
      ],
      { part: 'word/footnotes.xml', id: '1' },
    ],
  ])('%s', async (_, source, edits, place) => {
    expect(await edit(source, edits)).toMatchObject({
      status: 'failed',
      edit: 1,
      earlierEdit: 0,
      step: 'address',
      places: [place],
    })
  })
})

describe('a place that is not in the file', () => {
  test.each<[string, Edit, object]>([
    ['a block', { ...on('setFont', 999), bold: true }, { block: 999 }],
    ['a row', { ...on('deleteTableRow', 19), row: 99 }, { block: 19 }],
    ['a section', { op: 'set_page_setup', section: 4, paper: 'A3' }, { section: 4 }],
    ['a comment', { op: 'delete_comment', id: '9' }, { part: 'word/comments.xml', id: '9' }],
    [
      'a note',
      { op: 'delete_note', kind: 'endnote', id: '9' },
      { part: 'word/endnotes.xml', id: '9' },
    ],
  ])('%s', async (_, wrong, place) => {
    expect(await edit(report, [wrong])).toMatchObject({
      status: 'failed',
      edit: 0,
      step: 'address',
      places: [place],
    })
  })
})

describe('what stands beside the text has places of its own', () => {
  test('headers and footers', async () => {
    const header = { op: 'set_header_footer', kind: 'header', text: 'For all pages' }
    const first = {
      op: 'set_header_footer',
      kind: 'footer',
      view: 'first',
      section: 0,
      text: 'One',
    }
    const answer = await edit(report, [header, first])
    const [here, there] = changesOf(answer)
    expect(here).toMatchObject({ edit: 0, before: here!.after })
    expect(there).toMatchObject({ edit: 1, before: null })
    const text = (place: object | null) =>
      xmlOf(bytesOf(answer), (place as { part: string }).part).replace(/<[^>]*>/g, '')
    expect(text(here!.after)).toContain('For all pages')
    expect(text(there!.after)).toContain('One')
    expect((await contentOf(bytesOf(answer))).sections[0]).toMatchObject({
      header: 'For all pages',
      footerFirst: 'One',
      titlePg: true,
    })
  })

  test('notes and comments, by the name that an edit gave them too', async () => {
    const answer = await edit(report, [
      { op: 'insert_footnote', blockIndex: 3, text: 'A new note', as: 'note' },
      {
        op: 'edit_note',
        kind: 'footnote',
        id: { created: 'note' },
        find: 'new',
        replace: 'changed',
      },
      { op: 'edit_note', kind: 'footnote', id: '2', find: '2019년', replace: '2018' },
      { op: 'add_comment', blockIndex: 4, comment: 'Look', as: 'comment' },
      { op: 'reply_comment', parentId: { created: 'comment' }, text: 'I did' },
      { op: 'resolve_comment', id: { created: 'comment' } },
    ])
    const { notes, comments } = await contentOf(bytesOf(answer))
    expect(
      notes.map(({ block, text }) => [block, text]).sort(([a], [b]) => Number(a) - Number(b)),
    ).toEqual([
      [3, 'A changed note'],
      [5, expect.any(String)],
      [24, expect.stringContaining('2018')],
    ])
    expect(comments).toMatchObject([
      { text: 'Look', block: 4, done: true },
      { text: 'I did', parentId: comments[0]!.id },
    ])
    expect(changesOf(answer)).toEqual(
      expect.arrayContaining([
        {
          edit: 2,
          before: { part: 'word/footnotes.xml', id: '2' },
          after: { part: 'word/footnotes.xml', id: '2' },
        },
        { edit: 5, before: null, after: { part: 'word/comments.xml', id: comments[0]!.id } },
      ]),
    )
  })

  test('sections, by the name of the one behind a break', async () => {
    const answer = await edit(report, [
      { op: 'insert_section_break', afterBlockIndex: 5, as: 'second' },
      { op: 'set_page_setup', section: { created: 'second' }, orientation: 'landscape' },
      { op: 'set_page_setup', section: 0, paper: 'A5' },
    ])
    const { sections } = await contentOf(bytesOf(answer))
    expect(sections).toMatchObject([
      { paper: 'A5', orientation: 'portrait' },
      { paper: 'A4', orientation: 'landscape' },
    ])
    expect(changesOf(answer)).toEqual(
      expect.arrayContaining([
        { edit: 1, before: null, after: { section: 1 } },
        { edit: 2, before: { section: 0 }, after: { section: 0 } },
      ]),
    )
  })

  test('the part, when an edit touches no block', async () => {
    const list = [
      { op: 'set_properties', core: { title: 'Changed' } },
      { op: 'define_style', styleId: 'Mine', name: 'Mine', run: { bold: true } },
      { op: 'set_watermark', text: 'DRAFT' },
    ]
    const inHeaders = {
      op: 'findReplace',
      find: '상반기',
      replace: 'H1',
      target: { scope: 'headers' },
    }
    const changes = changesOf(await edit(report, list))
    const partsOf = (index: number) =>
      changes.flatMap(({ edit, after }) => (edit === index && 'part' in after! ? [after.part] : []))
    expect(partsOf(0)).toEqual(['docProps/core.xml'])
    expect(partsOf(1)).toEqual(['word/styles.xml'])
    expect(partsOf(2)).toEqual([expect.stringMatching(/^word\/header\d+\.xml$/)])
    expect(changesOf(await edit(report, [inHeaders]))).toEqual([
      { ...changes.find(({ edit }) => edit === 2), edit: 0 },
    ])
  })
})

describe('what GenOffice numbers anew after each edit is still the one of the file', () => {
  const inserted = (text: string) =>
    paragraph(`<w:ins w:id="1" w:author="Ann" w:date="2024-01-02T03:04:05Z">${run(text)}</w:ins>`)
  const tracked = documentOf(inserted('new'), inserted('new'), paragraph(run('Last')))

  test('a tracked change, also beside one like it', async () => {
    const accept = { op: 'accept_changes', ids: ['r1'] }
    expect(await edit(tracked, [accept, { op: 'reject_changes', ids: ['r1'] }])).toMatchObject({
      status: 'failed',
      edit: 1,
      earlierEdit: 0,
      step: 'address',
    })
    const both = bytesOf(await edit(tracked, [accept, { op: 'reject_changes', ids: ['r2'] }]))
    expect(await textsOf(both)).toEqual(['new', 'Last'])
    const moved = await edit(tracked, [
      insert(-1, 'Above'),
      { op: 'moveBlocks', blockIndexes: [0], afterBlockIndex: 2 },
      { op: 'reject_changes', ids: ['r1'] },
    ])
    const { blocks, revisions } = await contentOf(bytesOf(moved))
    expect(blocks.map(({ text }) => text)).toEqual(['Above', 'new', 'Last'])
    expect(revisions).toMatchObject([{ block: 1 }])
  })

  test('a note, when a new one takes the number of a deleted one', async () => {
    const answer = await edit(report, [
      { op: 'delete_note', kind: 'footnote', id: '2' },
      { op: 'insert_footnote', blockIndex: 3, text: 'Fresh', as: 'fresh' },
      {
        op: 'edit_note',
        kind: 'footnote',
        id: { created: 'fresh' },
        find: 'Fresh',
        replace: 'Newer',
      },
    ])
    const { notes } = await contentOf(bytesOf(answer))
    const now = notes.find(({ text }) => text === 'Newer')
    expect(now).toMatchObject({ id: '2', block: 3 })
    const part = 'word/footnotes.xml'
    expect(changesOf(answer)).toEqual(
      expect.arrayContaining([
        { edit: 0, before: { part, id: '2' }, after: null },
        { edit: 1, before: null, after: { part, id: '2' } },
        { edit: 2, before: null, after: { part, id: '2' } },
      ]),
    )
  })

  test('a note whose name says that it is an endnote', async () => {
    const endnote = { op: 'insert_endnote', blockIndex: 3, text: 'At the end', as: 'end' }
    const change = { op: 'edit_note', id: { created: 'end' }, find: 'At', replace: 'Near' }
    const answer = await edit(report, [endnote, change])
    const { notes } = await contentOf(bytesOf(answer))
    expect(notes.find(({ kind }) => kind === 'endnote')).toMatchObject({ text: 'Near the end' })
    expect(await edit(report, [endnote, { ...change, kind: 'footnote' }])).toMatchObject({
      status: 'failed',
      edit: 1,
      step: 'address',
    })
  })

  test('a picture in the text, after the row with the one before it was deleted', async () => {
    const source = documentOf(
      table([paragraph(pictureOf(20))], [paragraph(pictureOf(30))]),
      paragraph(run('Gallery')),
    )
    const remove = { ...on('deleteTableRow', 0), row: 0 }
    const show = (picture: number): Edit => ({
      op: 'insert_content',
      afterBlockIndex: 1,
      html: `<p>See <img src="doc:0.${picture}"></p>`,
    })
    const size = {
      ...on('setImageProperties', 0),
      pictureIndex: 1,
      widthPx: 50,
      heightPx: 40,
    }
    const { blocks } = await contentOf(bytesOf(await edit(source, [remove, show(1), size])))
    expect(blocks[0]!.pictures).toMatchObject([{ widthPx: 50 }])
    expect(blocks[2]!.pictures).toMatchObject([{ widthPx: 30 }])
    expect(await edit(source, [remove, show(0)])).toMatchObject({
      status: 'failed',
      edit: 1,
      earlierEdit: 0,
      step: 'address',
    })
  })
})

test('a picture of the blocks that hold a text, after another one before it went', async () => {
  const added = `<w:ins w:id="50" w:author="Ann" w:date="2024-01-02T03:04:05Z">${pictureOf(20)}</w:ins>`
  const source = documentOf(
    paragraph(run('Figure ') + added + run(' and ') + pictureOf(30)),
    paragraph(run('Last')),
  )
  const reject = { op: 'reject_changes', all: true }
  const size = (pictureIndex: number) => ({
    op: 'setImageProperties',
    target: { containsText: 'Figure' },
    pictureIndex,
    widthPx: 300,
    heightPx: 150,
  })
  expect(await edit(source, [reject, size(0)])).toMatchObject({
    status: 'failed',
    edit: 1,
    earlierEdit: 0,
    step: 'address',
  })
  const { blocks } = await contentOf(bytesOf(await edit(source, [reject, size(1)])))
  expect(blocks[0]!.pictures).toMatchObject([{ widthPx: 300, heightPx: 150 }])
})

describe('an edit answers for what it changed itself', () => {
  test('of two that change text beside the pages', async () => {
    const set = (kind: string, text: string) => ({ op: 'set_header_footer', kind, text })
    const source = bytesOf(await edit(report, [set('header', 'Draft'), set('footer', '2025')]))
    const swap = (find: string, replace: string, scope: string) => ({
      op: 'findReplace',
      find,
      replace,
      target: { scope },
    })
    const answer = await edit(source, [
      swap('Draft', 'Final', 'headers'),
      swap('2025', '2026', 'footers'),
    ])
    expect(changesOf(answer).map(({ edit, after }) => ({ edit, after }))).toEqual([
      { edit: 0, after: { part: 'word/header1.xml' } },
      { edit: 1, after: { part: 'word/footer1.xml' } },
    ])
  })

  test('of two that change properties', async () => {
    const answer = await edit(report, [
      { op: 'set_properties', core: { title: 'Title' } },
      { op: 'set_properties', custom: { Reviewer: 'Ann' } },
    ])
    expect(changesOf(answer).map(({ edit, after }) => ({ edit, after }))).toEqual([
      { edit: 0, after: { part: 'docProps/core.xml' } },
      { edit: 1, after: { part: 'docProps/custom.xml' } },
    ])
  })

  test('that names only some of its blocks', async () => {
    const source = documentOf(...['One', 'Two', 'Three'].map((text) => paragraph(run(text))))
    const remove = { op: 'deleteBlocks', target: { blockIndexes: [0, 1], containsText: 'Two' } }
    const answer = await edit(source, [remove])
    expect(changesOf(answer)).toEqual([{ edit: 0, before: { block: 1 }, after: null }])
    expect(await textsOf(bytesOf(answer))).toEqual(['One', 'Three'])
  })
})

describe('after tracked changes were settled', () => {
  const by = 'w:author="Ann" w:date="2024-01-02T03:04:05Z"'
  const accept = { op: 'accept_changes', all: true }
  const deleted = (text: string) =>
    `<w:del w:id="60" ${by}><w:r><w:delText>${text}</w:delText></w:r></w:del>`
  const mark = `<w:rPr><w:del w:id="61" ${by}/></w:rPr>`
  const heading = (block: number) => ({ ...on('setHeadingLevel', block), level: 2 })
  const rows = ['a', 'b', 'c'].map((text) => [paragraph(run(text)), paragraph(run(text))])
  let cell = 0
  const withoutColumn = table(...rows).replace(/<\/w:tcPr>/g, (end) =>
    cell++ % 2 === 0 ? `<w:cellDel w:id="${70 + cell}" ${by}/>${end}` : end,
  )
  const withoutRow = table(...rows).replace(
    /(<\/w:tr>)<w:tr>/,
    `$1<w:tr><w:trPr><w:del w:id="60" ${by}/></w:trPr>`,
  )
  const colour = { ...on('setTableCellFormat', 0), range: { row: 2, col: 1 }, fill: '#FFCC00' }

  test('the edits of other paragraphs land where they should', async () => {
    const source = documentOf(
      paragraph(run('First')),
      paragraph(deleted('Gone'), mark),
      paragraph(run('Second') + deleted(' word')),
      paragraph(run('Third')),
    )
    const answer = await edit(source, [heading(0), accept, heading(2), heading(3)])
    const { blocks } = await contentOf(bytesOf(answer))
    expect(blocks.map(({ type, text }) => [type, text])).toEqual([
      ['heading', 'First'],
      ['heading', 'Second'],
      ['heading', 'Third'],
    ])
    expect(await edit(source, [accept, heading(1)])).toMatchObject({
      status: 'failed',
      edit: 1,
      earlierEdit: 0,
    })
  })

  test.each([
    ['a column', withoutColumn],
    ['a row', withoutRow],
  ])('a table that lost %s takes its next edit in the next call', async (_, tracked) => {
    const source = documentOf(tracked, paragraph(run('Last')))
    const settled = bytesOf(await edit(source, [accept, heading(1)]))
    expect((await contentOf(settled)).blocks[1]).toMatchObject({ type: 'heading', text: 'Last' })
    for (const [edits, at] of [
      [[accept, colour], 1],
      [[colour, accept], 1],
    ] as const)
      expect(await edit(source, edits)).toMatchObject({
        status: 'unsupported',
        edit: at,
        reason: expect.stringContaining('in the next call'),
      })
    const { table: size } = (await contentOf(settled)).blocks[0]!
    const last = { row: size!.rows - 1, col: size!.cols - 1 }
    expect(await edit(settled, [{ ...colour, range: last }])).toMatchObject({ status: 'done' })
  })

  test('a paragraph that was joined with another takes its next edit in the next call', async () => {
    const source = documentOf(
      paragraph(run('First'), mark),
      paragraph(run('Second')),
      paragraph(run('Last')),
    )
    for (const block of [0, 1])
      expect(await edit(source, [accept, heading(block)])).toMatchObject({
        status: 'unsupported',
        edit: 1,
        reason: expect.stringContaining('joined it with another paragraph'),
      })
    const centre = { ...on('setParagraphFormat', 1), align: 'center' }
    expect(await edit(source, [centre, accept])).toMatchObject({ status: 'unsupported', edit: 1 })
    const answer = await edit(source, [accept, heading(2)])
    expect(await textsOf(bytesOf(answer))).toEqual(['FirstSecond', 'Last'])
  })
})

describe('a range', () => {
  const fill = { ...on('setTableCellFormat', 19), fill: '#FFCC00' }
  test('of cells leaves out the row that an edit put between them', async () => {
    const answer = await edit(report, [
      { ...fill, range: { row: 1, col: 0 } },
      { ...on('insertTableRow', 19), row: 1 },
      { ...fill, range: { row: 1, col: 0, rowEnd: 2 } },
    ])
    const rows = changesOf(answer).filter(({ edit }) => edit === 2)
    expect(rows.map(({ after }) => after)).toEqual([
      { block: 19, row: 1, col: 0 },
      { block: 19, row: 3, col: 0 },
    ])
  })

  test('of blocks fails when another stands between, and names the edit that put it there', async () => {
    const move = { op: 'moveBlocks', blockIndexes: [6], afterBlockIndex: 3 }
    const bold = { ...on('setFont', 4), bold: true }
    expect(await edit(report, [move, bold, replace(3, 4, 'Other')])).toMatchObject({
      status: 'failed',
      edit: 2,
      earlierEdit: 0,
      step: 'address',
    })
    const mixed = { ...replace(4, 5, 'Other'), endBlockIndex: { created: 'new' } }
    expect(await edit(report, [insert(5, 'New', 'new'), mixed])).toMatchObject({
      status: 'failed',
      edit: 1,
      step: 'address',
    })
  })
})

describe('sections', () => {
  const source = documentOf(
    paragraph(run('a0')),
    paragraph(run('a1'), sheet()),
    paragraph(run('b2')),
    paragraph(run('b3')),
  )
  const breakAfter = (afterBlockIndex: number, as = 'new'): Edit => ({
    op: 'insert_section_break',
    afterBlockIndex,
    as,
  })
  const turn = (section: unknown): Edit => ({
    op: 'set_page_setup',
    section,
    orientation: 'landscape',
  })
  const turned = async (answer: EditAnswer) => {
    const { sections } = await contentOf(bytesOf(answer))
    return sections.map(({ orientation }) => orientation === 'landscape')
  }

  test.each<[string, number, unknown, boolean[]]>([
    ['the new one, after a break within a section', 2, { created: 'new' }, [false, false, true]],
    ['the first part, after a break within a section', 2, 1, [false, true, false]],
    [
      'the new one, after a break at the end of a section',
      1,
      { created: 'new' },
      [false, true, false],
    ],
    ['the one behind it, after a break at its start', 1, 1, [false, false, true]],
    ['the first one, after a break above it', -1, 0, [false, true, false]],
  ])('%s', async (_, after, section, expected) => {
    const answer = await edit(source, [breakAfter(after), turn(section)])
    expect(await turned(answer)).toEqual(expected)
    expect(changesOf(answer).filter(({ edit, before }) => edit === 0 && !before)).toContainEqual({
      edit: 0,
      before: null,
      after: { section: expect.any(Number) },
    })
  })

  test('stay when the paragraph at their end is replaced', async () => {
    const answer = await edit(source, [replace(1, 1, 'Other'), turn(0)])
    expect(await turned(answer)).toEqual([true, false])
    expect(await textsOf(bytesOf(answer))).toEqual(['a0', 'Other', 'b2', 'b3'])
  })

  test('take a header by their place in the file, or not at all', async () => {
    const header = { op: 'set_header_footer', kind: 'header', text: 'Top' }
    const last = bytesOf(await edit(source, [breakAfter(2), header]))
    expect((await contentOf(last)).sections.map(({ header }) => header)).toEqual(['', '', 'Top'])
    const between = [on('deleteBlocks', 1), breakAfter(2), { ...header, section: 1 }]
    const { sections } = await contentOf(bytesOf(await edit(source, [...between].slice(0, 2))))
    expect(sections).toHaveLength(2)
    expect(await edit(source, between)).toMatchObject({ status: 'failed', edit: 2 })
  })
})

describe('names', () => {
  test('say what they are, and are given once', async () => {
    const wrong = [insert(1, 'x', 'it'), { op: 'resolve_comment', id: { created: 'it' } }]
    expect(await edit(report, wrong)).toMatchObject({ status: 'failed', edit: 1, step: 'address' })
    expect(await edit(report, [insert(1, 'x', 'it'), insert(1, 'y', 'it')])).toMatchObject({
      status: 'failed',
      edit: 1,
    })
    expect(await edit(report, [{ ...on('deleteBlocks', 3), as: 'it' }])).toMatchObject({
      status: 'failed',
      edit: 0,
    })
  })
})

describe('a picture', () => {
  test('in a text goes into new text by its place, also behind edits that moved it', async () => {
    const source = withPart(report, 'word/document.xml', (xml) =>
      xml.replace(/<w:r>(?=(?:(?!<w:r>).)*?<a:blip)/s, '<w:r><w:t>Seen: </w:t></w:r><w:r>'),
    )
    const answer = await edit(source, [
      insert(1, 'Above'),
      { op: 'insert_content', afterBlockIndex: 0, html: '<p>See <img src="doc:13.0"></p>' },
    ])
    const { blocks } = await contentOf(bytesOf(answer))
    const picture = { altText: '1월부터 6월까지의 월별 입고 건수 막대그래프' }
    expect(blocks[1]).toMatchObject({ text: 'See ', pictures: [picture] })
    expect(blocks[15]).toMatchObject({ text: 'Seen:', pictures: [picture] })
  })

  test('beside a new table leaves the name to the table', async () => {
    const source = documentOf(paragraph(run('Old') + pictureOf(20)), paragraph(run('Last')))
    const html = '<table><tr><td>x</td></tr></table>'
    const answer = await edit(source, [
      { ...replace(0, 0, '', 'table'), html },
      { ...on('insertTableRow', { created: 'table' }), row: 0 },
    ])
    const { blocks } = await contentOf(bytesOf(answer))
    expect(blocks).toMatchObject([{ table: { rows: 2 } }, { pictures: [{ widthPx: 20 }] }, {}])
  })
})

test('a list in a document that has none gets its definition', async () => {
  const list = {
    op: 'insert_content',
    html: '<ol><li>One</li><li>Two</li></ol>',
    afterBlockIndex: -1,
  }
  const { blocks } = await contentOf(bytesOf(await edit(blank, [list])))
  expect(blocks.slice(0, 2)).toMatchObject([
    { type: 'listitem', text: 'One' },
    { type: 'listitem', text: 'Two' },
  ])
})
