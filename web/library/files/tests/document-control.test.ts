import { unzipSync } from 'fflate'
import { describe, expect, test } from 'vitest'
import type { Edit } from '../contract'
import { withPart } from './decks'
import {
  control,
  documentOf,
  on,
  paragraph,
  pictureOf,
  report,
  run,
  sheet,
  table,
} from './documents'
import { bytesOf, changedParts, xmlOf } from './library'
import { documentIn, openSession } from './session'

const { edit, read } = openSession()
const MAIN = 'word/document.xml'
const PIECE =
  /<w:tag w:val="([^"]*)"\/>|<w:sdtContent>|<\/w:sdtContent>|<w:tbl>|<\/w:tbl>|<w:t(?: [^>]*)?>([^<]*)/g

const outlineOf = (file: Uint8Array, part = MAIN) =>
  [...xmlOf(file, part).matchAll(PIECE)]
    .map(([piece, tag, words]) => {
      if (tag !== undefined) return tag
      if (words !== undefined) return words
      if (piece.endsWith('tbl>')) return piece.startsWith('</') ? ')' : '('
      return piece.startsWith('</') ? ']' : '['
    })
    .join(' ')

const words = (text: string, look = '') => paragraph(run(text), look)
const [before, after] = [words('Before'), words('After')]
const alone = documentOf(before, control('a', words('Old')), after)
const three = documentOf(before, control('a', words('A') + words('B') + words('C')), after)
const inOther = documentOf(
  before,
  control('out', words('O1') + control('in', words('I1') + words('I2')) + words('O2')),
  after,
)
const replace = (from: number, to: number, html: string): Edit => ({
  op: 'replace_blocks',
  startBlockIndex: from,
  endBlockIndex: to,
  html,
})
const two = '<p>New</p><p>More</p>'
const holding = (kind: string, content = words('Old')) =>
  documentOf(before, control('a', content).replace('</w:sdtPr>', `${kind}</w:sdtPr>`), after)

describe('all blocks that take the place of a paragraph in a content control are in it', () => {
  test.each<[string, Uint8Array, Edit[], string]>([
    ['the only one', alone, [replace(1, 1, two)], 'Before a [ New More ] After'],
    [
      'the only one, by three',
      alone,
      [replace(1, 1, '<p>1</p><p>2</p><p>3</p>')],
      'Before a [ 1 2 3 ] After',
    ],
    [
      'the only one, whose words come again first',
      alone,
      [replace(1, 1, '<p>Old</p><p>More</p>')],
      'Before a [ Old More ] After',
    ],
    [
      'the only one, whose words come again last',
      alone,
      [replace(1, 1, '<p>New</p><p>Old</p>')],
      'Before a [ New Old ] After',
    ],
    ['the first of three', three, [replace(1, 1, two)], 'Before a [ New More B C ] After'],
    ['the second of three', three, [replace(2, 2, two)], 'Before a [ A New More C ] After'],
    ['the last of three', three, [replace(3, 3, two)], 'Before a [ A B New More ] After'],
    [
      'all three, by four',
      three,
      [replace(1, 3, `${two}<p>3</p><p>4</p>`)],
      'Before a [ New More 3 4 ] After',
    ],
    [
      'the only one of the document',
      documentOf(control('a', '<w:p/>')),
      [{ op: 'insert_content', html: two }],
      'a [ New More ]',
    ],
    [
      'the end of a section',
      documentOf(before, control('a', words('Old', sheet())), after),
      [replace(1, 1, two)],
      'Before a [ New More ] After',
    ],
    [
      'one that a table and a heading take the place of as well',
      alone,
      [replace(1, 1, '<h2>H</h2><p>New</p><table><tr><td>T</td></tr></table>')],
      'Before a [ H New ( T ) ] After',
    ],
    [
      'one that an edit of the call puts another one of the same name around',
      alone,
      [
        { op: 'wrap_content_control', startBlockIndex: 0, endBlockIndex: 2, tag: 'a' },
        replace(1, 1, '<p>New</p>'),
      ],
      'a [ Before a [ New ] After ]',
    ],
    [
      'one that only headings take the place of, in an empty document',
      documentOf(control('a', '<w:p/>')),
      [{ op: 'insert_content', html: '<h1>Title</h1><h2>Part</h2>' }],
      'a [ Title Part ]',
    ],
    [
      'one behind another control, that a heading takes the place of as well',
      inOther,
      [replace(4, 4, '<h2>H</h2><p>New</p>')],
      'Before out [ O1 in [ I1 I2 ] H New ] After',
    ],
    [
      'one before another control',
      inOther,
      [replace(1, 1, two)],
      'Before out [ New More in [ I1 I2 ] O2 ] After',
    ],
    [
      'one that only headings take the place of',
      three,
      [replace(3, 3, '<h1>H</h1><h2>K</h2>')],
      'Before a [ A B H K ] After',
    ],
    [
      'the last one of a control in another',
      inOther,
      [replace(3, 3, two)],
      'Before out [ O1 in [ I1 New More ] O2 ] After',
    ],
    [
      'the last one around another control',
      inOther,
      [replace(4, 4, two)],
      'Before out [ O1 in [ I1 I2 ] New More ] After',
    ],
    [
      'the first of two controls that look the same',
      documentOf(
        before,
        ...['Old', 'Next'].map((text) =>
          control('a', words(text)).replace(/<w:id w:val="\d+"\/>/, ''),
        ),
        after,
      ),
      [replace(1, 1, two)],
      'Before a [ New More ] a [ Next ] After',
    ],
  ])('%s', async (_, source, edits, expected) => {
    const file = bytesOf(await edit(source, edits))
    expect(outlineOf(file)).toBe(expected)
    expect(changedParts(source, file)).toEqual(['docProps/core.xml', MAIN])
  })

  const both = documentOf(control('a', words('Old')), control('b', words('A') + words('B')), after)
  const later = replace(2, 2, '<p>1</p><p>2</p>')
  test.each<[string, Uint8Array, Edit[], string]>([
    ['in two controls', both, [replace(0, 0, two), later], 'a [ New More ] b [ A 1 2 ] After'],
    [
      'in two controls, from the end',
      both,
      [later, replace(0, 0, two)],
      'a [ New More ] b [ A 1 2 ] After',
    ],
    [
      'and the last one is deleted',
      three,
      [replace(2, 2, two), on('deleteBlocks', 3)],
      'Before a [ A New More ] After',
    ],
    [
      'and the first of the new ones is deleted',
      alone,
      [replace(1, 1, two), { op: 'deleteBlocks', target: { containsText: 'New' } }],
      'Before a [ More ] After',
    ],
    [
      'and the control is taken away',
      three,
      [replace(3, 3, two), { op: 'unwrap_content_control', tag: 'a' }],
      'Before A B New More After',
    ],
  ])('when one call has several edits, %s', async (_, source, edits, expected) => {
    expect(outlineOf(bytesOf(await edit(source, edits)))).toBe(expected)
  })

  const heading = words('Heading', '<w:pStyle w:val="Heading2"/>')
  const numbered = (tag: string, content: string, id = 7) =>
    control(tag, content).replace('<w:sdtPr>', `<w:sdtPr><w:id w:val="${id}"/>`)
  const mixed = '<p>N1</p><h2>K</h2><p>N2</p>'
  test.each<[string, string[], Edit, string]>([
    [
      'of a control and the heading behind it',
      [numbered('a', words('X')), heading],
      replace(1, 2, mixed),
      'Before a [ N1 ] K N2 After',
    ],
    [
      'of a control and the table behind it',
      [numbered('a', words('X')), table(['T'])],
      replace(1, 2, '<p>N1</p><table><tr><td>K</td></tr></table><p>N2</p>'),
      'Before a [ N1 ] ( K ) N2 After',
    ],
    [
      'of a control and the heading that starts another one',
      [numbered('a', words('X')), numbered('b', heading + words('Y'), 8)],
      replace(1, 2, mixed),
      'Before a [ N1 ] b [ K N2 Y ] After',
    ],
    [
      'of the second of two controls of one id',
      [numbered('a', words('X')), numbered('a', words('Y'))],
      replace(2, 2, '<h2>K</h2><p>N1</p>'),
      'Before a [ X ] a [ K N1 ] After',
    ],
    [
      'of the second of two controls of one tag and no id',
      [control('a', words('X')), control('a', words('Y'))],
      replace(2, 2, '<h2>K</h2><p>N1</p>'),
      'Before a [ X ] a [ K N1 ] After',
    ],
  ])('and no other block is, in the place %s', async (_, content, change, expected) => {
    const source = documentOf(before, ...content, after)
    expect(outlineOf(bytesOf(await edit(source, [change])))).toBe(expected)
  })

  test('and in a call for the file that came out', async () => {
    const first = bytesOf(await edit(alone, [replace(1, 1, two)]))
    const { blocks } = documentIn(await read(first))
    expect(blocks.map(({ controls }) => controls?.map(({ tag }) => tag))).toEqual([
      undefined,
      ['a'],
      ['a'],
      undefined,
    ])
    const second = bytesOf(await edit(first, [replace(2, 2, '<p>1</p><p>2</p>')]))
    expect(outlineOf(second)).toBe('Before a [ New 1 2 ] After')
  })
})

describe('there is no file when a block would not be in the control', () => {
  test.each([
    ['plain text', '<w:text/>'],
    ['plain text with line breaks', '<w:text w:multiLine="1"/>'],
    ['a date', '<w:date><w:dateFormat w:val="yyyy"/></w:date>'],
    ['a list to choose from', '<w:comboBox><w:listItem w:value="x"/></w:comboBox>'],
  ])('because it is for %s, which is one paragraph', async (_, kind) => {
    const source = holding(kind)
    expect(await edit(source, [replace(1, 1, two)])).toMatchObject({
      status: 'failed',
      step: 'check',
      edit: 0,
      reason: expect.stringContaining('"a" around block 1 holds one paragraph'),
      places: [{ block: 1 }],
    })
    const file = bytesOf(await edit(source, [replace(1, 1, '<p>New</p>')]))
    expect(outlineOf(file)).toBe('Before a [ New ] After')
  })

  test('because it ends with an item of a list', async () => {
    const item = words('L', '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>')
    const source = documentOf(before, control('a', words('A') + item), after)
    const items = replace(2, 2, '<ul><li>1</li><li>2</li></ul>')
    expect(await edit(source, [items])).toMatchObject({
      status: 'failed',
      step: 'check',
      reason: expect.stringContaining('content control "a" around block 2 is not around'),
    })
  })

  test('because it holds a picture, which stays', async () => {
    const source = documentOf(before, control('a', paragraph(pictureOf(100))), after)
    expect(await edit(source, [replace(1, 1, two)])).toMatchObject({
      status: 'failed',
      step: 'check',
      reason: expect.stringContaining('content control "a" around block 1 is not around'),
    })
  })

  test('because it is one of plain text in a header', async () => {
    const [header] = Object.keys(unzipSync(report)).filter((name) => /header\d*\.xml$/.test(name))
    const source = (kind: string) =>
      withPart(report, header!, (xml) =>
        xml.replace(
          /(<w:hdr[^>]*>)[\s\S]*(<\/w:hdr>)/,
          (_, start: string, end: string) =>
            start + control('h', words('Old')).replace('</w:sdtPr>', `${kind}</w:sdtPr>`) + end,
        ),
      )
    const lines: Edit = { op: 'set_header_footer', kind: 'header', text: 'New\nMore' }
    expect(await edit(source('<w:text/>'), [lines])).toMatchObject({
      status: 'failed',
      step: 'check',
      edit: 0,
      places: [{ part: header }],
    })
    expect(outlineOf(bytesOf(await edit(source(''), [lines])), header)).toBe('h [ New More ]')
  })

  test('because the same call made it', async () => {
    const wrap = { op: 'wrap_content_control', startBlockIndex: 0, tag: 'mine' }
    expect(await edit(alone, [wrap, replace(0, 0, two)])).toMatchObject({
      status: 'failed',
      step: 'check',
      reason: expect.stringContaining('content control "mine"'),
    })
  })

  const END = '</w:sdtContent></w:sdt>'
  const spoiled = (change: (xml: string) => string) => (file: Uint8Array) =>
    withPart(file, MAIN, change)
  const endBehind = (text: string) => (xml: string) =>
    xml.replace(END, '').replace(new RegExp(`(<w:t[^>]*>${text}</w:t></w:r></w:p>)`), `$1${END}`)
  const again = (xml: string) => {
    const [start] = /<w:sdt>[\s\S]*?<w:sdtContent>/.exec(xml)!
    return xml.replace(/(<w:t[^>]*>New<\/w:t><\/w:r><\/w:p>)/, `$1${END}${start}`)
  }
  test('because the control is there twice', async () => {
    const source = documentOf(before, control('a', words('Old')), words('Next'), after)
    const twice = spoiled((xml) => {
      const [start] = /<w:sdt>[\s\S]*?<w:sdtContent>/.exec(xml)!
      return xml.replace(/<w:p>(?:(?!<w:p>).)*More<\/w:t><\/w:r><\/w:p>/, `${start}$&${END}`)
    })
    expect(await edit(source, [replace(1, 2, two)], twice)).toMatchObject({
      status: 'failed',
      step: 'check',
      reason: expect.stringContaining('content control "a"'),
    })
  })

  test('because it was around a table', async () => {
    const source = documentOf(before, control('a', table(['T'])), after)
    expect(await edit(source, [replace(1, 1, two)])).toMatchObject({
      status: 'failed',
      step: 'check',
      edit: 0,
      reason: expect.stringContaining('content control "a" around block 1'),
    })
  })

  test.each<[string, Uint8Array, number, (xml: string) => string]>([
    ['the last new block is behind it', alone, 1, endBehind('New')],
    ['the last new block is behind one of three', three, 3, endBehind('New')],
    ['the new blocks are in two that look the same', alone, 1, again],
    ['the rest of it is in another that looks the same', three, 2, again],
  ])('because %s', async (_, source, at, change) => {
    expect(await edit(source, [replace(at, at, two)], spoiled(change))).toMatchObject({
      status: 'failed',
      step: 'check',
      edit: 0,
      reason: expect.stringContaining('content control "a"'),
      places: [{ block: at }],
    })
  })
})
