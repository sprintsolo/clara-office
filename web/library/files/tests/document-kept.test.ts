import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { describe, expect, test } from 'vitest'
import type { Edit } from '../contract'
import { withPart } from './decks'
import {
  control,
  documentOf,
  EXAMPLES,
  expectTheRestAsItWas,
  on,
  paragraph,
  pictureOf,
  report,
  reviewed,
  run,
  sheet,
} from './documents'
import { bytesOf, changedParts, xmlOf } from './library'
import { documentIn, openSession } from './session'

const { edit, read } = openSession()
const contentOf = async (file: Uint8Array) => documentIn(await read(file))
const bodyOf = (file: Uint8Array) => xmlOf(file, 'word/document.xml')
const accept: Edit = { op: 'accept_changes', all: true }
const by = 'w:id="1" w:author="Ann" w:date="2024-01-02T03:04:05Z"'
const deletedMark = `<w:rPr><w:del ${by}/></w:rPr>`
const heading = { ...on('setHeadingLevel', 0), level: 1 }
const last = paragraph(run('Last'))
const replaceBy = (html: string, endBlockIndex = 0): Edit => ({
  op: 'replace_blocks',
  startBlockIndex: 0,
  endBlockIndex,
  html,
})
const wide = '<w:type w:val="oddPage"/><w:cols w:num="2"/>'
const paragraphs = (file: Uint8Array) => bodyOf(file).match(/<w:p[ >][\s\S]*?<\/w:p>/g)!

const REBUILT: [string, Edit][] = [
  ['a heading', heading],
  ['an item of a list', { ...on('setList', 0), kind: 'number' }],
  ['a paragraph with another style', { ...on('applyStyle', 0), styleId: 'Caption' }],
  ['new text', replaceBy('<p>New</p>')],
  ['a new heading', replaceBy('<h2>New</h2>')],
  ['a new item of a list', replaceBy('<ul><li>New</li></ul>')],
]

describe('a section still ends where it did', () => {
  const source = documentOf(paragraph(run('End'), sheet(wide)), last)
  test.each(REBUILT)('in what becomes %s', async (_, each) => {
    const answer = await edit(source, [each])
    const file = bytesOf(answer)
    expect(paragraphs(file)[0]).toContain(sheet(wide))
    expect((await contentOf(file)).sections).toEqual((await contentOf(source)).sections)
    await expectTheRestAsItWas(source, answer)
  })

  test.each([
    ['more', '<p>One</p><p>Two</p><h2>Three</h2>', 0, ['One', 'Two', 'Three', 'Last']],
    ['fewer', '<p>One</p>', 1, ['One', 'Last']],
  ])('in the last of %s paragraphs', async (_, html, to, texts) => {
    const before = to ? [paragraph(run('Start'))] : []
    const longer = documentOf(...before, paragraph(run('End'), sheet(wide)), last)
    const file = bytesOf(await edit(longer, [replaceBy(html, to)]))
    const { blocks, sections } = await contentOf(file)
    expect(blocks.map(({ text }) => text)).toEqual(texts)
    expect(sections).toMatchObject([
      { lastBlock: texts.length - 2, columns: { count: 2 } },
      { lastBlock: texts.length - 1 },
    ])
  })

  test('with the setup that the same list gives it', async () => {
    const setup = { op: 'set_page_setup', section: 0, orientation: 'landscape' }
    const file = bytesOf(await edit(source, [heading, setup]))
    expect(paragraphs(file)[0]).toContain('w:orient="landscape"')
    const { sections } = await contentOf(file)
    expect(sections).toMatchObject([
      { orientation: 'landscape', lastBlock: 0 },
      { orientation: 'portrait' },
    ])
  })

  test('with a tracked change of its setup', async () => {
    const from = '<w:sectPr><w:cols w:num="3"/></w:sectPr>'
    const changed = sheet(`${wide}<w:sectPrChange ${by}>${from}</w:sectPrChange>`)
    const tracked = documentOf(paragraph(run('End'), changed), last)
    for (const each of [heading, replaceBy('<h2>New</h2>'), replaceBy('<p>One</p><p>Two</p>')])
      expect(bodyOf(bytesOf(await edit(tracked, [each])))).toContain(changed)
    const setup = { op: 'set_page_setup', section: 0, orientation: 'landscape' }
    const file = bytesOf(await edit(tracked, [heading, setup]))
    expect(paragraphs(file)[0]).toMatch(/w:orient="landscape".*<w:cols w:num="3"\/>.*<\/w:sectPr>/)
    expect((await contentOf(file)).sections).toHaveLength(2)
  })

  test('when its last paragraph is joined to the one before it', async () => {
    const tracked = documentOf(
      paragraph(run('First'), deletedMark),
      paragraph(run(' second'), sheet(wide)),
      last,
    )
    const file = bytesOf(await edit(tracked, [accept, { ...on('setFont', 2), bold: true }]))
    const { blocks, sections } = await contentOf(file)
    expect(blocks.map(({ text }) => text)).toEqual(['First second', 'Last'])
    expect(sections).toMatchObject([{ lastBlock: 0, columns: { count: 2 } }, { lastBlock: 1 }])
  })

  test('unless a tracked change that is settled takes the whole paragraph', async () => {
    const gone = `<w:del ${by}><w:r><w:delText>Second</w:delText></w:r></w:del>`
    const tracked = documentOf(
      paragraph(run('First')),
      paragraph(gone, deletedMark + sheet()),
      last,
    )
    expect(await edit(tracked, [accept])).toMatchObject({ status: 'done' })
  })
})

describe('a content control stays around its paragraph', () => {
  test.each(REBUILT)('when that becomes %s', async (_, each) => {
    const source = documentOf(control('part', paragraph(run('In'))), last)
    const file = bytesOf(await edit(source, [each]))
    const [before, inside] = bodyOf(file).split(/<w:sdtContent>|<\/w:sdtContent>/)
    expect(before).toContain('<w:tag w:val="part"/>')
    expect(inside).toMatch(/^<w:p>(?:(?!<w:p>)[\s\S])*<\/w:p>$/)
    expect((await contentOf(file)).blocks[0]!.controls).toMatchObject([{ tag: 'part' }])
  })

  test.each([0, 1, 2])('when paragraph %i of three in it becomes a heading', async (at) => {
    const three = ['a', 'b', 'c'].map((text) => paragraph(run(text))).join('')
    const source = documentOf(control('part', three), last)
    const file = bytesOf(await edit(source, [{ ...on('setHeadingLevel', at), level: 2 }]))
    expect(bodyOf(file).match(/<w:sdt>/g)).toHaveLength(1)
    const { blocks } = await contentOf(file)
    expect(blocks.map(({ controls }) => controls?.[0]?.tag)).toEqual([
      'part',
      'part',
      'part',
      undefined,
    ])
  })

  test('when it was the only one of an empty document', async () => {
    const source = documentOf(control('part', '<w:p/>'))
    const file = bytesOf(await edit(source, [{ op: 'insert_content', html: '<h1>Title</h1>' }]))
    expect(bodyOf(file)).toMatch(/<w:sdtContent>(?:(?!<\/w:sdtContent>).)*Title/)
    const several = [{ op: 'insert_content', html: '<h1>Title</h1><h2>Part</h2>' }]
    expect(await edit(source, several)).toMatchObject({
      status: 'failed',
      reason: expect.stringContaining('does not have the content control "part"'),
    })
  })

  test('when its changes were accepted before', async () => {
    const added = `<w:ins ${by}>${run('In')}</w:ins>`
    const source = documentOf(control('part', paragraph(added)), last)
    const { blocks } = await contentOf(bytesOf(await edit(source, [accept, heading])))
    expect(blocks[0]).toMatchObject({ type: 'heading', controls: [{ tag: 'part' }] })
  })

  test('when the paragraph before it was a tracked deletion', async () => {
    const gone = `<w:del ${by}><w:r><w:delText>Gone</w:delText></w:r></w:del>`
    const source = documentOf(
      paragraph(gone, deletedMark),
      control('part', paragraph(run('In'))),
      last,
    )
    const second = { ...on('setHeadingLevel', 1), level: 2 }
    const { blocks } = await contentOf(bytesOf(await edit(source, [accept, second])))
    expect(blocks[0]).toMatchObject({ type: 'heading', controls: [{ tag: 'part' }] })
  })

  test('and goes when the list that made it takes it off', async () => {
    const source = documentOf(paragraph(run('Free')), control('part', paragraph(run('In'))), last)
    const wrap = (tag: string) => ({ op: 'wrap_content_control', startBlockIndex: 0, tag })
    const unwrap = (tag: string) => ({ op: 'unwrap_content_control', tag })
    const both = await contentOf(bytesOf(await edit(source, [wrap('part'), unwrap('part')])))
    expect(both.blocks.map(({ controls }) => controls)).toEqual([undefined, undefined, undefined])
    const again = await contentOf(
      bytesOf(await edit(source, [wrap('new'), unwrap('new'), wrap('later')])),
    )
    expect(again.blocks.map(({ controls }) => controls?.[0]?.tag)).toEqual([
      'later',
      'part',
      undefined,
    ])
  })
})

describe('a break of a section', () => {
  const header = (more = {}) => ({ op: 'set_header_footer', kind: 'header', text: 'Top', ...more })
  const end = (afterBlockIndex: number, more = {}) => ({
    op: 'insert_section_break',
    afterBlockIndex,
    ...more,
  })

  test('behind its last paragraph leaves the start of that section', async () => {
    const source = documentOf(paragraph(run('End'), sheet(wide)), last)
    const file = bytesOf(await edit(source, [end(0, { type: 'continuous' })]))
    const starts = bodyOf(file).match(/<w:sectPr>[\s\S]*?<\/w:sectPr>/g)!
    expect(starts).toHaveLength(3)
    expect(starts[0]).toBe(sheet(wide))
    expect(starts[1]).toContain('<w:type w:val="continuous"/>')
    expect(starts[1]).not.toContain('oddPage')
  })

  const two = documentOf(paragraph(run('a')), paragraph(run('b')))
  const three = documentOf(paragraph(run('a')), paragraph(run('b'), sheet()), last)
  test.each<[string, Uint8Array, Edit[], number[]]>([
    ['the only section', two, [header(), end(0)], [0, 1]],
    ['the first page', two, [header({ view: 'first' }), end(0)], [0, 1]],
    ['the first of two sections', three, [header({ section: 0 }), end(0)], [0, 1]],
    ['a section that is broken twice', two, [header(), end(0), end(-1)], [0, 1, 2]],
  ])('leaves the new header on both parts of %s', async (_, source, list, having) => {
    const { sections } = await contentOf(bytesOf(await edit(source, list)))
    const shown = sections.map((each) => each.headerFirst ?? each.header)
    for (const at of having) expect(shown[at]).toBe('Top')
  })

  test('gives no header to a section before it', async () => {
    const source = documentOf(paragraph(run('a'), sheet()), paragraph(run('b')), last)
    const file = bytesOf(await edit(source, [header({ section: 1 }), end(1)]))
    expect((await contentOf(file)).sections.map((each) => each.header)).toEqual(['', 'Top', 'Top'])
  })
})

describe('comments', () => {
  const add = (author: string, text = 'Text') => ({
    op: 'add_comment',
    blockIndex: 0,
    text,
    comment: 'New',
    author,
  })
  test('the only one is deleted and another one added', async () => {
    const source = bytesOf(await edit(documentOf(paragraph(run('Text')), last), [add('Ann')]))
    const { id } = (await contentOf(source)).comments[0]!
    const file = bytesOf(await edit(source, [{ op: 'delete_comment', id }, add('Bob')]))
    expect((await contentOf(file)).comments).toMatchObject([{ author: 'Bob', text: 'New' }])
  })

  test('the newest one is deleted and another one added', async () => {
    const { comments } = await contentOf(reviewed)
    const newest = comments.toSorted((a, b) => Number(b.id) - Number(a.id))[0]!
    const file = bytesOf(
      await edit(reviewed, [{ op: 'delete_comment', id: newest.id }, add('Bob', '계약서')]),
    )
    const now = (await contentOf(file)).comments
    expect(now.find(({ text }) => text === 'New')).toMatchObject({ author: 'Bob', done: false })
    expect(now.map(({ id }) => id)).not.toContain(newest.id)
  })
})

test('a note is found without its kind when the file has its number once', async () => {
  const file = bytesOf(
    await edit(report, [
      { op: 'insert_endnote', blockIndex: 3, text: 'At the end' },
      { op: 'edit_note', id: '1', find: '오배송률', replace: 'Rate' },
    ]),
  )
  const { notes } = await contentOf(file)
  expect(notes.find(({ kind, id }) => kind === 'footnote' && id === '1')!.text).toContain('Rate')
  expect(notes.find(({ kind }) => kind === 'endnote')!.text).toBe('At the end')
})

test('a document whose main part has another name', async () => {
  const renamed = (part: string) => {
    const {
      'word/document.xml': main,
      'word/_rels/document.xml.rels': links,
      ...rest
    } = unzipSync(report)
    const named = (name: string) =>
      strToU8(strFromU8(rest[name]!).replaceAll('word/document.xml', `word/${part}`))
    return zipSync({
      ...rest,
      '_rels/.rels': named('_rels/.rels'),
      '[Content_Types].xml': named('[Content_Types].xml'),
      [`word/${part}`]: main!,
      [`word/_rels/${part}.rels`]: links!,
    })
  }
  for (const part of ['document2.xml', 'text.xml']) {
    const source = renamed(part)
    const answer = await edit(source, [{ ...on('setFont', 3), bold: true }])
    expect(xmlOf(bytesOf(answer), `word/${part}`)).toContain('<w:b/>')
    expect(changedParts(source, bytesOf(answer))).toEqual(['docProps/core.xml', `word/${part}`])
    expect((await contentOf(source)).blocks).toEqual((await contentOf(report)).blocks)
  }
  expect(await read(renamed('more/text.xml'))).toMatchObject({ status: 'unsupported' })
})

test('the numbers of a chart go into the sheet that it reads', async () => {
  const made = bytesOf(await edit(report, EXAMPLES.insert_chart!.edits))
  const parts = unzipSync(made)
  const name = Object.keys(parts).find((part) => part.endsWith('.xlsx'))!
  const chart = Object.keys(parts).find((part) => /charts\/chart\d+\.xml$/.test(part))!
  const book = unzipSync(parts[name]!)
  const [first, second] = ['xl/worksheets/sheet1.xml', 'xl/worksheets/sheet2.xml']
  const changed = (xml: Uint8Array, from: RegExp, to: string) =>
    strToU8(strFromU8(xml).replace(from, to))
  const links = 'xl/_rels/workbook.xml.rels'
  const other = changed(book[first]!, /<v>1<\/v>/, '<v>999</v>')
  const source = zipSync({
    ...parts,
    [name]: zipSync({
      ...book,
      [second]: book[first]!,
      [first]: other,
      'xl/workbook.xml': changed(
        book['xl/workbook.xml']!,
        /<\/sheets>/,
        '<sheet name="My &amp; data!" sheetId="2" r:id="rId9"/></sheets>',
      ),
      [links]: changed(
        book[links]!,
        /<\/Relationships>/,
        '<Relationship Id="rId9" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/></Relationships>',
      ),
    }),
    [chart]: strToU8(strFromU8(parts[chart]!).replace(/(?<=<c:f>)[^!<]*!/g, "'My &amp; data!'!")),
  })
  const numbers = { op: 'edit_chart', blockIndex: 5, series: [{ index: 0, values: [7, 8] }] }
  const now = unzipSync(unzipSync(bytesOf(await edit(source, [numbers])))[name]!)
  expect(strFromU8(now[first]!)).toBe(strFromU8(other))
  expect(strFromU8(now[second]!).match(/<v>[^<]*<\/v>/g)).toEqual(['<v>7</v>', '<v>8</v>'])
})

test('a header with fewer lines keeps the picture beside the words of the last one, also when another edit empties the footer', async () => {
  const [header] = Object.keys(unzipSync(report)).filter((name) => /word\/header/.test(name))
  const links = header!.replace('word/', 'word/_rels/') + '.rels'
  const line = paragraph(
    pictureOf(20).replace(/r:embed="[^"]*"/, 'r:embed="rId1"') + run('Confidential'),
  )
  const source = zipSync({
    ...unzipSync(
      withPart(report, header!, (xml) =>
        xml
          .replace(/(<w:hdr\b[^>]*)>[\s\S]*(?=<\/w:hdr>)/, `$1>${paragraph(run('Title'))}${line}`)
          .replace(
            /<w:hdr\b(?![^>]*xmlns:wp=)/,
            '<w:hdr xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"',
          ),
      ),
    ),
    [links]: strToU8(
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/image1.png"/></Relationships>',
    ),
  })
  const set = (kind: string, text: string) => ({ op: 'set_header_footer', kind, text })
  const file = bytesOf(await edit(source, [set('header', 'New'), set('footer', '')]))
  expect(xmlOf(file, header!)).toMatch(/New[\s\S]*<w:p>[\s\S]*r:embed="rId1"/)
  expect(xmlOf(file, header!)).not.toContain('Confidential')
  expect(await edit(source, [set('header', '')])).toMatchObject({ status: 'done' })
})
