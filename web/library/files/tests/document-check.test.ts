import { strFromU8, unzipSync, zipSync } from 'fflate'
import { describe, expect, test } from 'vitest'
import type { Edit, EditAnswer, FieldShape } from '../contract'
import { withPart } from './decks'
import {
  at,
  control,
  documentOf,
  EXAMPLES,
  expectTheRestAsItWas,
  field,
  on,
  paragraph,
  report,
  reviewed,
  run,
  sheet,
  table,
} from './documents'
import { PIXEL } from './every-edit'
import { bytesOf, inRepo, sample } from './library'
import { documentIn, openSession } from './session'

const { edit, read, capabilities } = openSession()
const MAIN = 'word/document.xml'
const HEADER = 'word/header1.xml'
const bold: Edit = { ...on('setFont', 3), bold: true }
const contentOf = async (file: Uint8Array) => documentIn(await read(file))

describe('the list of what is possible', () => {
  test('describes every edit that GenOffice has, or says why not, and an example is here', async () => {
    const { docx } = await capabilities()
    const refused = docx.filter((each) => !each.supported)
    expect(refused).toEqual([
      { op: 'remove_parts', supported: false, reason: expect.stringMatching(/\w+ .*\.$/) },
    ])
    const supported = docx.filter((each) => each.supported).map(({ op }) => op)
    expect(Object.keys(EXAMPLES).sort()).toEqual(supported.sort())
  })

  test('says which fields are places, and what an edit creates', async () => {
    const { docx } = await capabilities()
    const place = (kind: string): FieldShape => expect.objectContaining({ place: kind })
    const found = (op: string) => docx.find((each) => each.op === op)
    expect(found('deleteTableRow')).toMatchObject({
      fields: {
        properties: {
          target: { properties: { blockIndexes: { items: place('block') } } },
          row: place('row'),
        },
      },
    })
    expect(found('insert_content')).toMatchObject({
      creates: 'block',
      fields: { properties: { afterBlockIndex: place('after') } },
    })
    expect(found('reply_comment')).toMatchObject({
      creates: 'comment',
      fields: { properties: { parentId: place('comment') } },
    })
  })
})

describe('reading', () => {
  test('gives the blocks, the tables and the pictures with the place that an edit takes', async () => {
    const { blocks } = await contentOf(report)
    expect(blocks.map(({ place }) => place)).toEqual(blocks.map((_, block) => ({ block })))
    expect(blocks[19]).toMatchObject({ type: 'table', table: { rows: 6, cols: 5 } })
    expect(blocks[13]).toMatchObject({ kind: 'image', pictures: [{ altText: /막대그래프$/ }] })
  })

  test('gives html that an edit takes', async () => {
    const { blocks } = await contentOf(report)
    const texts = blocks.flatMap(({ html, text }, index) => (html ? [{ index, html, text }] : []))
    expect(texts.length).toBeGreaterThan(20)
    const written = await edit(
      report,
      texts.map(({ html }) => ({ op: 'insert_content', html, afterBlockIndex: 0 })),
    )
    const copies = (await contentOf(bytesOf(written))).blocks.slice(1, texts.length + 1)
    expect(copies.map(({ text }) => text).reverse()).toEqual(texts.map(({ text }) => text))
  })

  test('gives comments, tracked changes, notes and sections', async () => {
    const { comments, revisions } = await contentOf(reviewed)
    expect(comments[1]).toMatchObject({ id: '1', parentId: '0', author: '오태민', block: 7 })
    expect(revisions[0]).toMatchObject({ id: 'r1', type: 'deletion', text: '6개월', block: 5 })
    const { notes, sections } = await contentOf(report)
    expect(notes[0]).toMatchObject({ kind: 'footnote', id: '1', block: 5 })
    expect(sections).toMatchObject([{ place: { section: 0 }, paper: 'A4', firstBlock: 0 }])
  })

  test('refuses what it can not read', async () => {
    const broken = withPart(report, MAIN, () => '<broken')
    expect(await read(broken)).toMatchObject({ status: 'failed', step: 'open' })
    expect(
      await read(inRepo('apps/docs/tests/encrypted-fixtures/office-agile-password.docx')),
    ).toMatchObject({ status: 'unsupported', reason: expect.stringContaining('password') })
  })
})

describe('the check is silent', () => {
  test.each(Object.keys(EXAMPLES))('on %s', async (op) => {
    const { source, edits } = EXAMPLES[op]!
    await expectTheRestAsItWas(source, await edit(source, edits))
  })

  test('on a picture, a table, a note and a comment that an edit is there to delete', async () => {
    const remove = [on('deleteBlocks', 13, 19), { op: 'delete_note', kind: 'footnote', id: '2' }]
    const answer = await edit(report, remove)
    await expectTheRestAsItWas(report, answer)
    const comment = { op: 'delete_comment', id: '2' }
    await expectTheRestAsItWas(reviewed, await edit(reviewed, [comment]))
  })

  const html = (html: string): Edit => ({ op: 'insert_content', afterBlockIndex: 0, html })
  const form = (op: string, more: object): Edit => ({ ...on(op, 0), ...more })
  const plain = documentOf(paragraph(run('Some words')), paragraph(run('Last')))
  const themed = documentOf(
    paragraph(
      run('Blue', '<w:color w:val="4472C4" w:themeColor="accent1"/>') +
        run(' and ') +
        run('fonts', '<w:rFonts w:asciiTheme="majorHAnsi" w:hAnsiTheme="majorHAnsi"/>'),
    ),
  )
  const withStyles = withPart(plain, 'word/styles.xml', (xml) =>
    xml.replace(
      '</w:styles>',
      '<w:style w:type="paragraph" w:styleId="Dots"><w:name w:val="Dots"/><w:pPr><w:numPr><w:numId w:val="1"/></w:numPr></w:pPr></w:style><w:style w:type="paragraph" w:styleId="Tabbed"><w:name w:val="Tabbed"/><w:pPr><w:tabs><w:tab w:val="right" w:pos="9000"/></w:tabs></w:pPr></w:style></w:styles>',
    ),
  )
  const inOne = (...content: string[]) =>
    documentOf(control('one', content.map((text) => paragraph(run(text))).join('')))
  const titled = documentOf(paragraph(run('Cover')), sheet('<w:titlePg/>'))
  const link = /<w:headerReference\b[^>]*r:id="([^"]*)"/.exec(strFromU8(unzipSync(report)[MAIN]!))!
  const firstHeader = sheet().replace(
    '<w:sectPr>',
    `<w:sectPr><w:headerReference w:type="first" r:id="${link[1]}"/>`,
  )
  const author = 'w:author="Ann" w:date="2024-01-02T03:04:05Z"'
  const moved = documentOf(
    `<w:moveFromRangeStart w:id="1" ${author} w:name="m"/><w:p><w:pPr><w:rPr><w:moveFrom w:id="2" ${author}/></w:rPr></w:pPr><w:moveFrom w:id="3" ${author}>${run('Moved')}</w:moveFrom></w:p><w:moveFromRangeEnd w:id="1"/>`,
    paragraph(run('Middle')),
    `<w:p><w:pPr><w:rPr><w:moveTo w:id="4" ${author}/></w:rPr></w:pPr><w:moveToRangeStart w:id="5" ${author} w:name="m"/><w:moveTo w:id="6" ${author}>${run('Moved')}</w:moveTo></w:p><w:moveToRangeEnd w:id="5"/>`,
    paragraph(run('Last')),
  )
  const anonymous = withPart(plain, 'word/settings.xml', (xml) =>
    xml.replace(/(<w:settings\b[^>]*>)/, '$1<w:removePersonalInformation/>'),
  )
  const merged =
    '<w:tbl><w:tblPr/><w:tblGrid><w:gridCol w:w="3000"/><w:gridCol w:w="3000"/></w:tblGrid>' +
    ['<w:vMerge w:val="restart"/>', '<w:vMerge/>']
      .map(
        (merge) =>
          `<w:tr><w:tc><w:tcPr>${merge}</w:tcPr>${paragraph(run('a'))}</w:tc><w:tc><w:tcPr/>${paragraph(run('b'))}</w:tc></w:tr>`,
      )
      .join('') +
    '</w:tbl>'

  test.each<[string, Uint8Array, Edit]>([
    ['a link in html', plain, html('<p>See <a href="https://example.com/">this</a></p>')],
    ['a link of words', plain, form('setFont', { link: { url: 'https://example.com/' } })],
    ['lines around a paragraph', plain, form('setParagraphFormat', { borders: 'tb' })],
    ['a quotation', plain, html('<blockquote>q</blockquote>')],
    ['a listing', plain, html('<pre>q</pre>')],
    ['a formula', plain, html('<formula>\\frac{a}{b^2}</formula>')],
    ['a colour over one of the theme', themed, form('setFont', { color: '#FF0000' })],
    ['a font over one of the theme', themed, form('setFont', { fontFamily: 'Arial' })],
    ['a style that numbers', withStyles, form('applyStyle', { styleId: 'Dots' })],
    ['a style with a tab stop', withStyles, form('applyStyle', { styleId: 'Tabbed' })],
    ['the first paragraph of a control', inOne('a', 'b', 'c'), on('deleteBlocks', 0)],
    ['the look of the first page', titled, { op: 'set_page_setup', titlePg: false }],
    [
      'the first page of an earlier section',
      documentOf(paragraph(run('a'), sheet()), paragraph(run('b'))),
      { op: 'set_header_footer', kind: 'footer', view: 'first', section: 0, text: 'One' },
    ],
    [
      'a first page that is shown now',
      documentOf(paragraph(run('a'), firstHeader), paragraph(run('b'))),
      { op: 'set_page_setup', section: 0, titlePg: true },
    ],
    ['a move that was tracked', moved, { op: 'accept_changes', all: true }],
    ['a picture behind the text without a scale', plain, { op: 'set_watermark', image: PIXEL }],
    [
      'a text box above its paragraph',
      plain,
      { op: 'insert_text_box', text: 'Up', width: '2in', height: '1in', x: '0in', y: '-1.5in' },
    ],
    [
      'a control that is not locked',
      plain,
      { op: 'wrap_content_control', startBlockIndex: 0, tag: ' part ', lock: 'none' },
    ],
    ['a document that keeps no names', anonymous, form('setFont', { bold: true })],
    ['a table with merged cells', documentOf(merged), form('insertTableRow', { row: 0 })],
    [
      'words of a cross-reference',
      documentOf(paragraph(run('In ') + field('REF _Top \\h', 'the top'))),
      form('setFont', { bold: true }),
    ],
  ])('on %s', async (_, source, each) => {
    expect(await edit(source, [each])).toMatchObject({ status: 'done' })
  })

  test.each(['removePersonalInformation', 'removeDateAndTime'])(
    'on a reviewed document whose settings say %s',
    async (setting) => {
      const source = withPart(reviewed, 'word/settings.xml', (xml) =>
        xml.replace(/(<w:settings\b[^>]*>)/, `$1<w:${setting}/>`),
      )
      expect(await edit(source, [form('setFont', { bold: true })])).toMatchObject({
        status: 'done',
      })
    },
  )

  test('on a property of the file that has a type', async () => {
    const own = (custom: object) => ({ op: 'set_properties', custom })
    const source = bytesOf(await edit(report, [own({ Approved: false, Due: 'x' })]))
    const dated = withPart(source, 'docProps/custom.xml', (xml) =>
      xml.replace('<vt:lpwstr>x</vt:lpwstr>', '<vt:filetime>2025-01-01T00:00:00Z</vt:filetime>'),
    )
    const answer = await edit(dated, [own({ Approved: 1, Due: '2026-06-15' })])
    expect(documentIn(await read(bytesOf(answer))).properties.custom).toEqual({
      Approved: 'true',
      Due: '2026-06-15T00:00:00Z',
    })
  })

  test('on a formula that takes the last place behind a table', async () => {
    const source = documentOf(table([paragraph(run('a'))]), paragraph(run('Last')))
    const formula = {
      op: 'replace_blocks',
      startBlockIndex: 1,
      endBlockIndex: 1,
      html: '<formula>x=1</formula>',
      as: 'formula',
    }
    const answer = await edit(source, [formula])
    expect(answer).toMatchObject({ status: 'done' })
    expect('changes' in answer && answer.changes).toContainEqual({
      edit: 0,
      before: null,
      after: { block: 1 },
    })
  })

  test('on an edit of every paragraph when a table has come to be the last block', async () => {
    const source = documentOf(paragraph(run('Intro')))
    const centred = { op: 'setParagraphFormat', target: { scope: 'document' }, align: 'center' }
    const list = [html('<table><tr><td>Cell</td></tr></table>'), centred]
    expect(await edit(source, list)).toMatchObject({ status: 'done' })
  })

  test('on new numbers in the empty points of a chart', async () => {
    const [chart] = EXAMPLES.insert_chart!.edits
    const empty = { ...chart, series: [{ name: 'S', values: [1, null] }] }
    const source = bytesOf(await edit(report, [empty]))
    const numbers = { op: 'edit_chart', blockIndex: 5, series: [{ index: 0, values: [7, 8] }] }
    const { blocks } = documentIn(await read(bytesOf(await edit(source, [numbers]))))
    expect(blocks[5]).toMatchObject({ chart: { series: [{ values: [7, 8] }] } })
  })

  test('on a file that is saved without a change', async () => {
    for (const source of [report, reviewed, sample('long.docx')])
      await expectTheRestAsItWas(source, await edit(source, []))
  })
})

const spoiled = (
  source: Uint8Array,
  part: string,
  spoil?: (xml: string) => string,
  edits: Edit[] = [bold],
): Promise<EditAnswer> => edit(source, edits, (saved) => withPart(saved, part, spoil))
const without = (pattern: RegExp) => (xml: string) => xml.replace(pattern, '')

describe('a file that is not what the edits left', () => {
  test('is refused when an edit was not saved', async () => {
    const original = strFromU8(unzipSync(report)[MAIN]!)
    expect(await spoiled(report, MAIN, () => original)).toEqual({
      status: 'failed',
      edit: 0,
      earlierEdit: null,
      step: 'check',
      reason: expect.stringContaining('Block 3 was read again, and'),
      places: [{ block: 3 }],
    })
    const header = { op: 'set_header_footer', kind: 'header', text: 'Top' }
    const toBottom = (xml: string) => xml.replace('Top', 'Bottom')
    expect(await spoiled(report, HEADER, toBottom, [header])).toMatchObject({
      status: 'failed',
      step: 'check',
      reason: expect.stringContaining('the header of section 0'),
    })
  })

  const chart = EXAMPLES.insert_chart!.edits
  test.each<[string, string, RegExp, object]>([
    [
      'a picture',
      MAIN,
      /<w:drawing>(?:(?!<w:drawing>)[\s\S])*?<a:blip[\s\S]*?<\/w:drawing>/,
      { block: 14 },
    ],
    [
      'a chart',
      MAIN,
      /<w:drawing>(?:(?!<w:drawing>)[\s\S])*?<c:chart[\s\S]*?<\/w:drawing>/,
      { block: 5 },
    ],
    ['a footnote', MAIN, /<w:footnoteReference w:id="1"\/>/, { block: 6 }],
    ['a comment', MAIN, /<w:comment(?:Reference|RangeStart|RangeEnd)[^>]*>/g, { block: 3 }],
  ])('is refused when %s is missing', async (what, part, missing, place) => {
    const full = bytesOf(await edit(report, [...chart, ...EXAMPLES.add_comment!.edits]))
    const answer = await spoiled(full, part, without(missing), [{ ...bold, target: at(1) }])
    expect(answer).toMatchObject({ status: 'failed', edit: null, step: 'check' })
    expect(answer).toMatchObject({ reason: expect.stringContaining(`has lost ${what}`) })
    expect('places' in answer && answer.places).toContainEqual(expect.objectContaining(place))
  })

  test.each([
    ['note', 'word/footnotes.xml', '오배송률은'],
    ['comment', 'word/comments.xml', 'Sure'],
  ])('is refused when the text of a %s is missing', async (what, part, text) => {
    const full = bytesOf(await edit(report, EXAMPLES.add_comment!.edits))
    const spoil = (xml: string) => xml.replace(new RegExp(`${text}[^<]*`), '')
    expect(await spoiled(full, part, spoil)).toMatchObject({
      status: 'failed',
      edit: null,
      step: 'check',
      reason: expect.stringContaining(`Every ${what} was read again, and 0.text is ""`),
    })
  })

  const inText = withPart(report, MAIN, (xml) =>
    xml.replace(/<w:r>(?=(?:(?!<w:r>).)*?<a:blip)/s, '<w:r><w:t>Seen:</w:t></w:r><w:r>'),
  )
  test.each<[string, Uint8Array, string, [string, string], Edit]>([
    ['watermark', report, HEADER, ['DRAFT', 'FINAL'], EXAMPLES.set_watermark!.edits[0]!],
    [
      'width of a picture in a line of text',
      inText,
      MAIN,
      ['cx="1905000"', 'cx="3905000"'],
      { ...on('setImageProperties', 13), widthPx: 200, heightPx: 100 },
    ],
    [
      'width of a column',
      report,
      MAIN,
      ['w:w="2835"', 'w:w="1905"'],
      { ...on('setTableCellFormat', 19), range: { row: 1, col: 1 }, width: '5cm' },
    ],
    [
      'content control',
      report,
      MAIN,
      ['w:val="part"', 'w:val="other"'],
      EXAMPLES.wrap_content_control!.edits[0]!,
    ],
  ])('is refused when it has another %s than the edit asks', async (_, source, part, by, each) => {
    const spoil = (xml: string) => xml.replaceAll(...by)
    expect(await spoiled(source, part, spoil, [each])).toMatchObject({
      status: 'failed',
      step: 'check',
    })
  })

  test('is refused when the workbook of a chart has the old numbers', async () => {
    const source = bytesOf(await edit(report, chart))
    const numbers = { op: 'edit_chart', blockIndex: 5, series: [{ index: 0, values: [7, 8] }] }
    const answer = await edit(source, [numbers], (saved) => {
      const [before, after] = [unzipSync(source), unzipSync(saved)]
      const name = Object.keys(before).find((part) => part.endsWith('.xlsx'))!
      return zipSync({ ...after, [name]: before[name]! })
    })
    expect(answer).toMatchObject({
      status: 'failed',
      edit: 0,
      step: 'check',
      reason: expect.stringContaining('does not have the number 7'),
    })
  })

  test.each([
    ['another paragraph', MAIN, (xml: string) => xml.replace('물류기획팀', '물류팀')],
    ['another look', MAIN, (xml: string) => xml.replace('w:w="11906"', 'w:w="11900"')],
    ['another style', 'word/styles.xml', (xml: string) => xml.replace('<w:b/>', '')],
    ['another theme', 'word/theme/theme1.xml', (xml: string) => xml.replace('<a:', ' <a:')],
    ['no picture behind the drawing', 'word/media/image1.png', undefined],
  ])('is refused when it has %s', async (_, part, spoil) => {
    expect(await spoiled(report, part, spoil)).toMatchObject({ status: 'failed', step: 'check' })
  })
})
