import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { describe, expect, test } from 'vitest'
import type { Edit } from '../contract'
import { withPart } from './decks'
import {
  control,
  documentOf,
  EXAMPLES,
  field,
  on,
  paragraph,
  pictureOf,
  report,
  run,
  table,
} from './documents'
import { PIXEL } from './every-edit'
import { bytesOf, inRepo, xmlOf } from './library'
import { documentIn, openSession } from './session'

const { edit, read } = openSession()
const contentOf = async (file: Uint8Array) => documentIn(await read(file))
const replace = (from: number, to: number, html = '<p>New</p>'): Edit => ({
  op: 'replace_blocks',
  startBlockIndex: from,
  endBlockIndex: to,
  html,
})
const fill = { ...on('setTableCellFormat', 0), fill: '#FFCC00' }

describe('a picture stays when text takes the place of its paragraph', () => {
  const altText = '1월부터 6월까지의 월별 입고 건수 막대그래프'
  const inText = withPart(report, 'word/document.xml', (xml) =>
    xml.replace(/<w:r>(?=(?:(?!<w:r>).)*?<a:blip)/s, '<w:r><w:t>Seen:</w:t></w:r><w:r>'),
  )
  test.each([
    ['on its own', report],
    ['in a line of text', inText],
  ])('%s', async (_, source) => {
    const answer = await edit(source, [replace(12, 13)])
    const { blocks } = await contentOf(bytesOf(answer))
    expect(blocks[12]!.text).toBe('New')
    const beside = blocks.slice(12, 14).flatMap(({ pictures }) => pictures ?? [])
    expect(beside).toMatchObject([{ altText }])
  })

  test('and goes when an edit deletes it', async () => {
    const answer = await edit(report, [on('deleteBlocks', 13)])
    expect((await contentOf(bytesOf(answer))).blocks[13]!.text).toMatch(/^그림 1/)
  })
})

test('the new numbers of a chart that GenOffice made are in the chart and in its workbook', async () => {
  const source = bytesOf(await edit(report, EXAMPLES.insert_chart!.edits))
  const numbers = {
    op: 'edit_chart',
    blockIndex: 5,
    series: [{ index: 0, name: 'Later', values: [7, 8] }],
  }
  const edited = bytesOf(await edit(source, [numbers]))
  const parts = unzipSync(edited)
  const [chart] = Object.keys(parts).filter((name) => /charts\/chart\d+\.xml$/.test(name))
  const [workbook] = Object.keys(parts).filter((name) => name.endsWith('.xlsx'))
  const values = (xml: string) => [...xml.matchAll(/<(?:c:)?v>([^<]*)</g)].map(([, value]) => value)
  expect(values(xmlOf(edited, chart!))).toEqual(expect.arrayContaining(['Later', '7', '8']))
  const cells = strFromU8(unzipSync(parts[workbook!]!)['xl/worksheets/sheet1.xml']!)
  const numbersIn = cells.replace(/<c\b[^>]*\bt="s"[^>]*>.*?<\/c>/gs, '')
  expect(values(numbersIn)).toEqual(['7', '8'])
  expect((await contentOf(edited)).blocks[5]).toMatchObject({
    chart: { series: [{ name: 'Later', values: [7, 8] }] },
  })
})

describe('what GenOffice loses is a failure', () => {
  const form = documentOf(
    table(
      [
        paragraph(run('Name')),
        paragraph(field('FORMTEXT', 'Ann', '<w:ffData><w:name w:val="n"/></w:ffData>')),
      ],
      [paragraph(run('Place')), paragraph(run('Seoul'))],
    ),
    paragraph(
      run('For ') + control('customer', run('Ann')) + run(' and ') + control('due', run('May')),
    ),
  )
  test.each<[string, Edit, string]>([
    [
      'another cell gets a colour',
      { ...fill, range: { row: 1, col: 0 } },
      'a field in row 0, column 1 of block 0',
    ],
    [
      'another row is deleted',
      { ...on('deleteTableRow', 0), row: 1 },
      'a field in row 0, column 1 of block 0',
    ],
    [
      'its words are replaced',
      { op: 'findReplace', find: 'May', replace: 'June' },
      'a content control of block 1',
    ],
  ])('a field or a control in the text, when %s', async (_, each, lost) => {
    expect(await edit(form, [each])).toMatchObject({
      status: 'failed',
      edit: 0,
      step: 'check',
      reason: expect.stringContaining(`lost ${lost}`),
    })
  })

  test('a table in a cell that gets borders', async () => {
    const inner = table([paragraph(run('x'))]) + paragraph('')
    const source = documentOf(table([paragraph(run('a')), inner]), paragraph(run('Last')))
    expect(await edit(source, [{ ...fill, range: { row: 0, col: 0 } }])).toMatchObject({
      status: 'failed',
      edit: 0,
      reason: expect.stringContaining('has got borders'),
    })
  })

  test('a note, when an edit deletes something else in the same block', async () => {
    const note = '<w:r><w:footnoteReference w:id="1"/></w:r>'
    const source = documentOf(
      table([paragraph(run('keep') + note)], [paragraph(run('temp'))]),
      paragraph(run('Last')),
    )
    const lost = (block: number) => ({
      status: 'failed',
      step: 'check',
      reason: expect.stringContaining(`a footnote of block ${block}`),
    })
    const row = { ...on('deleteTableRow', 0), row: 1 }
    expect(await edit(source, [row, replace(0, 0)])).toMatchObject({ ...lost(0), edit: 1 })
    const drop = { op: 'deleteBlocks', target: { containsText: 'Drop' } }
    const two = replace(5, 5, '<p>Keep</p><p>Drop</p>')
    expect(await edit(report, [two, drop])).toMatchObject({ ...lost(5), edit: 0 })
  })

  const box = pictureOf(20)
    .replace('drawingml/2006/picture', 'wordprocessingShape')
    .replace(/<pic:pic>.*<\/pic:pic>/s, '<wps:wsp xmlns:wps="shape"><wps:txbx/></wps:wsp>')
  const tracked = `<w:ins w:id="50" w:author="Ann" w:date="2024-01-02T03:04:05Z">${run('new')}</w:ins>`
  test.each<[string, Edit[], number]>([
    [
      'one of the new paragraphs is deleted',
      [
        replace(0, 0, '<p>Keep</p><p>Drop</p>'),
        { op: 'deleteBlocks', target: { containsText: 'Drop' } },
      ],
      0,
    ],
    ['its tracked changes were accepted', [{ op: 'accept_changes', all: true }, replace(0, 0)], 1],
  ])('a drawing in a paragraph that is replaced, also when %s', async (_, edits, by) => {
    const source = documentOf(paragraph(tracked + box), paragraph(run('Last')))
    expect(await edit(source, edits)).toMatchObject({
      status: 'failed',
      edit: by,
      reason: expect.stringContaining('has lost a drawing of block 0'),
    })
  })

  const due = control('due', run('May'))
  const accept = { op: 'accept_changes', all: true }
  test('a drawing in a row that stayed when the table was replaced', async () => {
    const rows = (last: string) =>
      documentOf(table([paragraph(run('a') + last)], [paragraph(run('b'))]), paragraph(run('Last')))
    const remove = (row: number) => ({ ...on('deleteTableRow', 0), row })
    expect(await edit(rows(box), [remove(1), replace(0, 0)])).toMatchObject({
      status: 'failed',
      edit: 1,
      reason: expect.stringContaining('has lost a drawing of block 0'),
    })
    expect(await edit(rows(box), [remove(0), replace(0, 0)])).toMatchObject({ status: 'done' })
  })

  test('a control in a cell, when a change in another cell is accepted', async () => {
    const cells = [paragraph(tracked), paragraph(due)]
    const source = documentOf(table(cells), paragraph(run('Last')))
    expect(await edit(source, [accept])).toMatchObject({
      status: 'failed',
      edit: 0,
      reason: expect.stringContaining('has lost a content control in row 0, column 1 of block 0'),
    })
  })

  const by = (author: string, content: string, kind = 'ins') =>
    `<w:${kind} w:id="${author.length}" w:author="${author}" w:date="2024-01-02T03:04:05Z">${content}</w:${kind}>`
  const [add, remove] = ['ins', 'del'].map(
    (kind) => (content: string) => by('Alice', content, kind),
  ) as [(content: string) => string, (content: string) => string]
  test.each<[string, string, Edit]>([
    ['accepted', add(due), accept],
    ['left to its author', add(due), { op: 'accept_changes', author: 'Bob' }],
    ['a rejected deletion', remove(due), { op: 'reject_changes', all: true }],
  ])('a control in a change of a table that is %s', async (_, content, settle) => {
    const cells = [paragraph(content), paragraph(by('Bob', run('ok')))]
    const source = documentOf(table(cells), paragraph(run('Last')))
    expect(await edit(source, [settle])).toMatchObject({
      status: 'failed',
      edit: 0,
      reason: expect.stringContaining('has lost a content control in row 0, column 0 of block 0'),
    })
  })

  const date = 'w:date="2024-01-02T03:04:05Z"'
  const goneCell = (author: string) => `<w:cellDel w:id="70" w:author="${author}" ${date}/>`
  const gridOf = (...rows: [mark: string, content: string][][]) => {
    const marks = rows.flat().map(([mark]) => mark)
    return table(...rows.map((cells) => cells.map(([, content]) => paragraph(content)))).replace(
      /<\/w:tcPr>/g,
      (end) => marks.shift() + end,
    )
  }
  const annForm = field('FORMTEXT', 'Ann', '<w:ffData><w:name w:val="n"/></w:ffData>')
  const [ann, bob] = [goneCell('Ann'), goneCell('Bob')]
  const [a, b, c] = ['a', 'b', 'c'].map((text) => run(text)) as [string, string, string]
  test.each<[string, string, Edit]>([
    [
      'when a single cell of the table goes',
      gridOf(
        [
          [ann, a],
          ['', b],
        ],
        [
          ['', c],
          ['', annForm],
        ],
      ),
      accept,
    ],
    [
      'when one of two deleted columns goes',
      gridOf(
        [
          ['', annForm],
          [ann, a],
          [bob, b],
        ],
        [
          ['', c],
          [ann, a],
          [bob, b],
        ],
      ),
      { op: 'accept_changes', author: 'Ann' },
    ],
    [
      'when a column goes beside merged cells',
      gridOf(
        [
          [ann, a],
          ['<w:gridSpan w:val="2"/>', b],
        ],
        [
          [ann, a],
          ['', c],
          ['', annForm],
        ],
      ),
      accept,
    ],
  ])('a field in a cell that stays, %s', async (_, tracked, settle) => {
    const source = documentOf(tracked, paragraph(run('Last')))
    expect(await edit(source, [settle])).toMatchObject({
      status: 'failed',
      edit: 0,
      reason: expect.stringContaining('has lost a field of block 0'),
    })
  })

  test('a control in a deletion that is left, when another change is settled', async () => {
    const source = documentOf(
      paragraph(add(run('New ')) + by('Bob', control('due', run('May')), 'del')),
      paragraph(run('Last')),
    )
    expect(await edit(source, [{ op: 'accept_changes', ids: ['r1'] }])).toMatchObject({
      status: 'failed',
      edit: 0,
      reason: expect.stringContaining('has lost a content control of block 0'),
    })
  })

  test('a control that stays, when GenOffice keeps the one of a rejected insertion for it', async () => {
    const mark = `<w:rPr><w:ins w:id="1" w:author="Bob" ${date}/></w:rPr>`
    const source = documentOf(
      paragraph(run('First ') + by('Bob', control('new', run('x'))), mark),
      paragraph(run('Second ') + control('customer', run('y'))),
      paragraph(run('Last')),
    )
    expect(await edit(source, [{ op: 'reject_changes', all: true }])).toMatchObject({
      status: 'failed',
      edit: 0,
      reason: expect.stringContaining('has lost a content control of block 0'),
    })
  })

  test('nothing, when a tracked change that is settled holds what goes', async () => {
    const settle = (kind: 'accept' | 'reject', more = {}) => ({ op: `${kind}_changes`, ...more })
    const all = { all: true }
    const last = paragraph(run('Last'))
    for (const [content, each] of [
      [remove(annForm), settle('accept', all)],
      [add(annForm), settle('reject', all)],
      [remove(pictureOf(20)), settle('accept', { author: 'alice' })],
    ] as const) {
      const source = documentOf(paragraph(run('Text ') + content), last)
      expect(await edit(source, [each])).toMatchObject({ status: 'done' })
    }
  })

  test('a control in a cell that is merged with another after a row was deleted', async () => {
    const source = documentOf(
      table([paragraph(run('a')), paragraph(due)], [paragraph(run('b')), paragraph(run('c'))]),
      paragraph(run('Last')),
    )
    const merge = {
      ...on('mergeTableCells', 0),
      range: { row: 0, col: 0, rowEnd: 0, colEnd: 1 },
    }
    expect(await edit(source, [{ ...on('deleteTableRow', 0), row: 1 }, merge])).toMatchObject({
      status: 'failed',
      reason: expect.stringContaining('has lost a content control in row 0, column 1 of block 0'),
    })
  })

  const cell = (look: string, content: string) =>
    `<w:tc><w:tcPr><w:tcW w:w="3000" w:type="dxa"/>${look}</w:tcPr>${paragraph(content)}</w:tc>`
  const grid = (...rows: string[]) =>
    documentOf(
      `<w:tbl><w:tblPr/><w:tblGrid><w:gridCol w:w="3000"/><w:gridCol w:w="3000"/></w:tblGrid>${rows.map((row) => `<w:tr>${row}</w:tr>`).join('')}</w:tbl>`,
      paragraph(run('Last')),
    )
  const wide = grid(cell('<w:gridSpan w:val="2"/>', due), cell('', '') + cell('', ''))
  const high = grid(
    cell('<w:vMerge w:val="restart"/>', due) + cell('', ''),
    cell('<w:vMerge/>', '') + cell('', ''),
  )
  test.each<[string, Uint8Array, Edit]>([
    ['its first column', wide, { ...on('deleteTableColumn', 0), col: 0 }],
    ['its last column', wide, { ...on('deleteTableColumn', 0), col: 1 }],
    ['its first row', high, { ...on('deleteTableRow', 0), row: 0 }],
    ['its last row', high, { ...on('deleteTableRow', 0), row: 1 }],
  ])('a control in a merged cell that stays without %s', async (_, source, each) => {
    expect(await edit(source, [each])).toMatchObject({
      status: 'failed',
      edit: 0,
      reason: expect.stringContaining('has lost a content control in row 0, column 0 of block 0'),
    })
  })

  test('the header of the section before a break, which has the same part', async () => {
    const edits = [
      { op: 'insert_section_break', afterBlockIndex: 3 },
      { op: 'set_header_footer', kind: 'header', text: 'Top' },
    ]
    expect(await edit(report, edits)).toMatchObject({ status: 'failed', edit: 1, step: 'check' })
    expect(await edit(report, edits.toReversed())).toMatchObject({ status: 'done' })
  })

  test('numbers beside those of a chart, in its workbook', async () => {
    const made = bytesOf(await edit(report, EXAMPLES.insert_chart!.edits))
    const parts = unzipSync(made)
    const name = Object.keys(parts).find((part) => part.endsWith('.xlsx'))!
    const book = unzipSync(parts[name]!)
    const sheet = 'xl/worksheets/sheet1.xml'
    const beside = '<row r="9"><c r="F9"><v>5</v></c></row></sheetData>'
    book[sheet] = strToU8(strFromU8(book[sheet]!).replace('</sheetData>', beside))
    const source = zipSync({ ...parts, [name]: zipSync(book) })
    const numbers = { op: 'edit_chart', blockIndex: 5, series: [{ index: 0, values: [7, 8] }] }
    expect(await edit(source, [numbers])).toMatchObject({
      status: 'failed',
      edit: 0,
      step: 'check',
      reason: expect.stringContaining('data in its workbook that it does not show (F9)'),
    })
  })

  test('new text in a cell that holds a table too', async () => {
    const source = inRepo(
      'apps/docs/tests/pagination-corpus/geometry/geo-float-tables-nested-hf.docx',
    )
    const other = { op: 'findReplace', find: 'The quick', replace: 'A slow' }
    expect(await edit(source, [other])).toMatchObject({ status: 'failed', edit: 0, step: 'check' })
  })
})

describe('what GenOffice would pass over is a failure', () => {
  const html = (html: string): Edit => ({ op: 'insert_content', afterBlockIndex: 0, html })
  const bold = { ...on('setFont', 3), bold: true }
  test.each<[string, Edit]>([
    ['a colour by its name', { ...bold, color: 'red' }],
    ['a field that is not known', { ...bold, colour: '#FF0000' }],
    ['no target', { op: 'setFont', bold: true }],
    ['a colour of the text of a table', { ...on('setFont', 19), color: '#FF0000' }],
    ['a list of a heading', { ...on('setList', 2), kind: 'bullet' }],
    ['an end of a list where none is', on('clearList', 3)],
    ['the size of a paragraph', { ...on('setImageProperties', 3), widthPx: 10 }],
    ['what is so already', { ...on('setHeadingLevel', 2), level: 1 }],
    ['a style that is not there', { ...on('applyStyle', 3), styleId: 'Nowhere' }],
    ['a style in html', html('<p style="color: red">x</p>')],
    ['a tag that is not known', html('<section><p>x</p></section>')],
    ['a word outside the items of a list', html('<ul>x<li>y</li></ul>')],
    ['bold words in a cell', html('<table><tr><td><b>x</b></td></tr></table>')],
    [
      'strong words in a paragraph of a cell',
      html('<table><tr><td><p><b>x</b></p></td></tr></table>'),
    ],
    ['an empty paragraph', html('<p>x</p><p></p>')],
    ['a picture from another place', html('<p><img src="https://example.com/a.png"></p>')],
    ['a picture by its address', { op: 'insert_image', url: 'https://example.com/a.png' }],
    [
      'a line that is a backslash before n',
      { op: 'set_header_footer', kind: 'header', text: 'C:\\new' },
    ],
    ['one of two ways', { op: 'set_page_setup', section: 0, blockIndex: 1, paper: 'A3' }],
    [
      'more values than categories',
      { op: 'insert_chart', kind: 'bar', categories: ['A'], series: [{ values: [1, 2] }] },
    ],
    ['words in place of a paragraph with a note', replace(5, 5)],
    ['a move to where it is', { op: 'moveBlocks', blockIndexes: [3], afterBlockIndex: 2 }],
    ['the same words', { op: 'findReplace', find: '남부센터', replace: '남부센터' }],
    ['no field', { ...on('setParagraphFormat', 3), align: undefined }],
    ['a property as it is', { op: 'set_properties', core: { subject: null } }],
    ['no field of a page', { op: 'set_page_setup', section: 0 }],
    ['a length that GenOffice does not read', { op: 'set_page_setup', width: '400000emu' }],
    [
      'blocks of the headers',
      { op: 'findReplace', find: 'a', replace: 'b', target: { scope: 'headers', matchCase: true } },
    ],
    [
      'a number that is counted anew',
      { ...on('insertField', 3), type: 'SEQ', args: 'Figure', result: '9' },
    ],
    [
      'a number that is counted anew, in small letters',
      { ...on('insertField', 3), type: 'seq', args: 'Figure', result: '9' },
    ],
    ['a watermark of both', { op: 'set_watermark', text: 'x', image: PIXEL }],
  ])('%s', async (_, each) => {
    expect(await edit(report, [each])).toMatchObject({ status: 'failed', edit: 0 })
  })

  test('an edit that GenOffice has, and the check could not see', async () => {
    const remove = { op: 'remove_parts', comments: true }
    expect(await edit(report, [remove])).toMatchObject({ status: 'unsupported', edit: 0 })
    expect(await edit(report, [{ op: 'setText' }])).toMatchObject({
      status: 'unsupported',
      edit: 0,
    })
  })
})
