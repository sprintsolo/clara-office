import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { describe, expect, test } from 'vitest'
import type { DocumentContent, Edit } from '../contract'
import {
  documentOf,
  field,
  on,
  paragraph,
  pictureOf,
  report,
  reviewed,
  run,
  sheet,
} from './documents'
import { bytesOf, sample } from './library'
import { linked, typed, withParts } from './parts'
import { documentIn, openSession } from './session'

const { edit, read, capabilities } = openSession()
const MAIN = 'word/document.xml'
const RELS = 'word/_rels/document.xml.rels'
const SETTINGS = 'word/settings.xml'
const TYPES = '[Content_Types].xml'

const append = (bytes: unknown, as?: string): Edit => ({
  op: 'append_document',
  bytes,
  ...(as !== undefined && { as }),
})
const made = async (source: Uint8Array, ...edits: Edit[]) => bytesOf(await edit(source, edits))
const contentOf = async (file: Uint8Array) => documentIn(await read(file))
const textsOf = ({ blocks }: DocumentContent) => blocks.map(({ text }) => text)
const letters = (text: string) => documentOf(...[...text].map((letter) => paragraph(run(letter))))
const [abc, xyz] = [letters('abc'), letters('xyz')]
const say = (blockIndex: unknown, html: string, more: object = {}): Edit => ({
  op: 'replace_blocks',
  startBlockIndex: blockIndex,
  endBlockIndex: blockIndex,
  html: `<p>${html}</p>`,
  ...more,
})
const behind = (afterBlockIndex: unknown, text: string, as?: string): Edit => ({
  op: 'insert_content',
  afterBlockIndex,
  html: `<p>${text}</p>`,
  ...(as && { as }),
})
const inMore = (block: number) => ({ created: 'more', block })
const lettersOf = async (...edits: Edit[]) =>
  textsOf(await contentOf(await made(abc, ...edits))).join('')

describe('one list with other edits', () => {
  test('finds a block of either file as it was passed in, whatever came between', async () => {
    expect(
      await lettersOf(
        behind(-1, '1'),
        append(xyz, 'more'),
        say(inMore(2), 'Z'),
        on('deleteBlocks', inMore(0) as never),
        say(0, 'A'),
        behind(inMore(1), '2', 'new'),
        say({ created: 'new' }, '3'),
        say(1, 'B'),
      ),
    ).toBe('1ABcy3Z')
  })

  test('keeps the blocks of two files apart', async () => {
    expect(
      await lettersOf(
        append(xyz, 'more'),
        say(inMore(0), 'X'),
        append(xyz, 'most'),
        say({ created: 'most', block: 0 }, '1'),
        say(inMore(1), 'Y'),
        say(1, 'B'),
      ),
    ).toBe('aBcXYz1yz')
  })

  test('takes the new file again as the first one of the next call', async () => {
    const file = await made(abc, append(xyz))
    expect(textsOf(await contentOf(await made(file, append(abc), say(4, 'Y')))).join('')).toBe(
      'abcxYzabc',
    )
  })

  test('takes the file as text in base64 as well', async () => {
    expect(await lettersOf(append(Buffer.from(xyz).toString('base64')))).toBe('abcxyz')
  })

  test('sets up a page of the second file', async () => {
    const landscape = {
      op: 'set_page_setup',
      section: { created: 'more', section: 0 },
      orientation: 'landscape',
    }
    const { sections } = await contentOf(await made(abc, append(xyz, 'more'), landscape))
    expect(sections.map(({ orientation }) => orientation)).toEqual(['portrait', 'landscape'])
  })

  test('answers a comment, takes a change and says a note anew by the ids of the second file', async () => {
    const more = (id: string) => ({ created: 'more', id })
    const [comments, notes] = [
      await contentOf(
        await made(
          reviewed,
          append(reviewed, 'more'),
          { op: 'reply_comment', parentId: more('2'), text: 'Theirs' },
          { op: 'reply_comment', parentId: '2', text: 'Ours' },
          { op: 'reject_changes', ids: [more('r1')] },
        ),
      ),
      await contentOf(
        await made(report, append(report, 'more'), {
          op: 'edit_note',
          id: more('2'),
          find: '송장',
          replace: 'Label',
        }),
      ),
    ]
    const alone = (await contentOf(reviewed)).revisions.length
    expect(
      comments.comments.flatMap(({ text, parentId }) =>
        /Theirs|Ours/.test(text) ? [[text, parentId]] : [],
      ),
    ).toEqual(
      expect.arrayContaining([
        ['Theirs', '5'],
        ['Ours', '2'],
      ]),
    )
    expect(comments.revisions).toHaveLength(alone * 2 - 1)
    expect(notes.notes.map(({ text }) => /Label/.test(text))).toEqual([false, false, false, true])
  })

  test.each<[string, Edit, RegExp]>([
    ['a block that is not there', say(inMore(3), 'x'), /"more" has no block 3\. It has 3, from 0/],
    ['no place', say({ created: 'more' }, 'x'), /names a whole file/],
    ['a name that no edit gave', say({ created: 'none', block: 0 }, 'x'), /none/],
    [
      'a comment that is not there',
      { op: 'reply_comment', parentId: { created: 'more', id: '9' }, text: 'x' },
      /"more" has no comment "9"/,
    ],
    ['a block of the new file', say(3, 'x'), /block 3/],
  ])('fails on %s', async (_, wrong, reason) => {
    expect(await edit(abc, [append(xyz, 'more'), wrong])).toMatchObject({
      status: 'failed',
      edit: 1,
      step: 'address',
      reason: expect.stringMatching(reason),
    })
  })

  test.each([
    ['the second file', inMore(1)],
    ['the first file', 1],
  ])('fails on a block of %s that an earlier edit took away', async (_, block) => {
    const list = [append(xyz, 'more'), on('deleteBlocks', block as never), say(block, 'x')]
    expect(await edit(abc, list)).toMatchObject({
      status: 'failed',
      edit: 2,
      earlierEdit: 1,
      step: 'address',
    })
  })

  test.each<[string, Edit]>([
    ['deleted', on('deleteBlocks', 2)],
    ['moved', { op: 'moveBlocks', blockIndexes: [2], afterBlockIndex: -1 }],
    ['followed', behind(2, '1')],
  ])('the end of the first file is not %s once another file follows', async (_, late) => {
    expect(await edit(abc, [append(xyz), late])).toMatchObject({
      status: 'failed',
      edit: 1,
      earlierEdit: 0,
      step: 'address',
      reason: expect.stringMatching(/Put this edit before that one/),
    })
    expect((await edit(abc, [late, append(xyz)])).status).toBe('done')
  })

  test.each<[string, object]>([
    ['by the words in it', { target: { containsText: 'c' } }],
    ['with all others', { target: { nodeType: 'docParagraph' } }],
  ])('the end of the first file is not deleted %s once another file follows', async (_, by) => {
    const late = { op: 'deleteBlocks', ...by }
    expect(await edit(abc, [append(xyz), late])).toMatchObject({
      status: 'failed',
      edit: 1,
      earlierEdit: 0,
      step: 'address',
      reason: expect.stringMatching(/Put this edit before that one/),
    })
  })

  test('the end of the first file does not take in the text of the next one', async () => {
    const mark = '<w:del w:id="90" w:author="Ann" w:date="2026-03-09T10:42:00Z"/>'
    const marked = documentOf(paragraph(run('a')), paragraph(run('b'), `<w:rPr>${mark}</w:rPr>`))
    const accept = { op: 'accept_changes', all: true }
    expect(await edit(marked, [append(xyz), accept])).toMatchObject({
      status: 'failed',
      edit: 1,
      earlierEdit: 0,
      step: 'address',
      reason: expect.stringMatching(/Put this edit before that one/),
    })
    const file = await contentOf(await made(marked, accept, append(xyz)))
    expect(textsOf(file)).toEqual(['a', 'b', 'x', 'y', 'z'])
  })

  test('a header set on the first file does not get onto the pages of the next one', async () => {
    const top = { op: 'set_header_footer', kind: 'header', text: 'Ours', section: 0 }
    expect(await edit(abc, [append(xyz), top])).toMatchObject({
      status: 'failed',
      edit: 1,
      earlierEdit: 0,
      step: 'address',
      reason: expect.stringMatching(/Put this edit before that one/),
    })
    const [ours, theirs] = [
      await contentOf(await made(abc, top, append(xyz))),
      await contentOf(
        await made(abc, append(xyz, 'more'), { ...top, section: { created: 'more', section: 0 } }),
      ),
    ]
    expect(ours.sections.map(({ header }) => header)).toEqual(['Ours', ''])
    expect(theirs.sections.map(({ header }) => header || null)).toEqual([null, 'Ours'])
  })

  test('a name of one place takes no number beside it', async () => {
    const wrong = say({ created: 'new', block: 2 }, 'x')
    expect(await edit(abc, [behind(0, '1', 'new'), wrong])).toMatchObject({
      status: 'failed',
      edit: 1,
      step: 'address',
      reason: expect.stringMatching(/"new" names one place/),
    })
  })

  test('one name has one meaning', async () => {
    expect(await edit(abc, [behind(0, '1', 'more'), append(xyz, 'more')])).toMatchObject({
      status: 'failed',
      edit: 1,
      step: 'address',
      reason: expect.stringContaining('"more"'),
    })
  })
})

describe('the changed places', () => {
  test('are the blocks and the section of the second file, and the parts that are new', async () => {
    const answer = await edit(abc, [behind(0, '1'), append(reviewed), on('deleteBlocks', 1)])
    if (answer.status !== 'done') throw new Error(answer.reason)
    const { blocks, comments } = await contentOf(reviewed)
    const of = (kind: string) =>
      answer.changes.filter(({ edit, after }) => edit === 1 && after && kind in after)
    expect(of('block').map(({ before, after }) => [before, after])).toEqual(
      blocks.map((_, index) => [null, { block: 3 + index }]),
    )
    expect(of('section')).toEqual([{ edit: 1, before: null, after: { section: 1 } }])
    expect(of('id')).toEqual(
      comments.map(({ id }) => ({
        edit: 1,
        before: null,
        after: { part: 'word/comments.xml', id },
      })),
    )
    expect(answer.changes).toEqual(
      expect.arrayContaining([
        { edit: 0, before: null, after: { block: 1 } },
        { edit: 2, before: { block: 1 }, after: null },
      ]),
    )
  })

  test('follow the second file where a later edit moves it', async () => {
    const answer = await edit(abc, [
      append(xyz, 'more'),
      { op: 'moveBlocks', blockIndexes: [inMore(2)], afterBlockIndex: -1 },
      { ...on('setFont', inMore(0) as never), bold: true },
    ])
    if (answer.status !== 'done') throw new Error(answer.reason)
    expect(textsOf(await contentOf(answer.bytes)).join('')).toBe('zabcxy')
    expect(
      answer.changes.filter(({ edit, after }) => edit === 0 && after && 'block' in after),
    ).toEqual([4, 5, 0].map((block) => ({ edit: 0, before: null, after: { block } })))
    expect(answer.changes).toContainEqual({ edit: 2, before: null, after: { block: 4 } })
  })
})

describe('a file saved as "Strict Open XML"', () => {
  const partsOf = (file: Uint8Array) => Object.entries(unzipSync(file))
  const inside = (bytes: Uint8Array) => strFromU8(bytes)
  const strict = (file: Uint8Array) =>
    zipSync(
      Object.fromEntries(
        partsOf(file).map(([name, bytes]) => [
          name,
          /\.(?:xml|rels)$/.test(name)
            ? strToU8(
                inside(bytes).replace(
                  /http:\/\/schemas\.openxmlformats\.org\/(wordprocessingml|drawingml|officeDocument)\/2006\/(main|relationships|wordprocessingDrawing|picture|chart)/g,
                  'http://purl.oclc.org/ooxml/$1/$2',
                ),
              )
            : bytes,
        ]),
      ),
    )
  const strictParts = (file: Uint8Array) =>
    partsOf(file).flatMap(([name, bytes]) => (inside(bytes).includes('purl.oclc.org') ? name : []))

  test.each([
    ['second', reviewed, strict(report)],
    ['first', strict(report), reviewed],
  ])('can be the %s one, and the two kinds are not mixed', async (_, first, second) => {
    expect(strictParts(strict(report))).toContain(MAIN)
    const merged = await made(first, append(second))
    expect(strictParts(merged)).toEqual([])
    expect(textsOf(await contentOf(merged))).toEqual([
      ...textsOf(await contentOf(first)),
      ...textsOf(await contentOf(second)),
    ])
  })
})

describe('what cannot be appended', () => {
  const colored = (color: string) =>
    withParts(xyz, {
      [MAIN]: (xml) => xml.replace('<w:body>', `<w:background w:color="${color}"/><w:body>`),
    })
  const macros = withParts(xyz, {
    'word/vbaProject.bin': 'code',
    [TYPES]: typed(['bin', 'application/vnd.ms-office.vbaProject']),
    [RELS]: linked([
      'rIdCode',
      'http://schemas.microsoft.com/office/2006/relationships/vbaProject',
      'vbaProject.bin',
    ]),
  })
  const parted = withParts(documentOf(paragraph('') + '<w:subDoc r:id="rIdPart"/>'), {
    [RELS]: linked(['rIdPart', 'subDocument', 'part.docx']),
  })

  test.each<[string, unknown, RegExp]>([
    ['macros', macros, /cannot be appended: it has macros/],
    ['parts of it in other files', parted, /cannot be appended: .*sub-documents/],
    [
      'pages of another colour',
      colored('FFEECC'),
      /cannot be appended: its pages have another color/,
    ],
    ['a deck', sample('plan.pptx'), /The second file: A Word file takes only another Word file/],
    ['a text', strToU8('hello'), /The second file: /],
  ])('%s', async (_, second, reason) => {
    const answer = await edit(abc, [say(0, 'A'), append(second)])
    expect(answer).toEqual({
      status: 'unsupported',
      edit: 1,
      reason: expect.stringMatching(reason),
    })
  })

  const uneven = documentOf(
    paragraph(run('x')),
    sheet('<w:pgBorders><w:top w:val="single" w:sz="4" w:space="1" w:color="auto"/></w:pgBorders>')
      .replace('w:left="1440"', 'w:left="2000" w:gutter="300"')
      .replace(' w:gutter="0"', ''),
  )
  const saying = (more: string, file = uneven) =>
    withParts(file, { [SETTINGS]: (xml) => xml.replace('<w:zoom w:percent="100"/>', `$&${more}`) })

  test.each([
    ['mirrored margins', '<w:mirrorMargins/>'],
    ['a gutter at the top', '<w:gutterAtTop/>'],
    ['pages folded as a book', '<w:bookFoldPrinting/>'],
    ['borders that meet those of the page', '<w:alignBordersAndEdges/>'],
    [
      'the colors of its theme in another order',
      '<w:clrSchemeMapping w:bg1="dark1" w:t1="light1"/>',
    ],
  ])('%s in one file only', async (what, setting) => {
    const said = saying(setting)
    for (const [one, other] of [
      [abc, said],
      [said, uneven],
    ] as const)
      expect(await edit(one, [append(other)])).toMatchObject({
        status: 'unsupported',
        edit: 0,
        reason: expect.stringContaining(what),
      })
    expect((await edit(said, [append(said)])).status).toBe('done')
  })

  test('is not refused for a setting that shows on none of its pages', async () => {
    const plain = saying('<w:mirrorMargins/><w:gutterAtTop/><w:alignBordersAndEdges/>', xyz)
    expect((await edit(abc, [append(plain)])).status).toBe('done')
  })

  test('another picture behind the pages', async () => {
    const pictured = (bytes: string) =>
      withParts(xyz, {
        [MAIN]: (xml) =>
          xml.replace(
            '<w:body>',
            '<w:background w:color="FFFFFF"><v:background><v:fill r:id="rIdBack" type="frame"/></v:background></w:background><w:body>',
          ),
        'word/media/back.png': bytes,
        [TYPES]: (xml) => (xml.includes('"png"') ? `${xml} ` : typed(['png', 'image/png'])(xml)),
        [RELS]: linked(['rIdBack', 'image', 'media/back.png']),
      })
    expect(await edit(pictured('one'), [append(pictured('two'))])).toMatchObject({
      status: 'unsupported',
      reason: expect.stringMatching(/another color or background/),
    })
    expect((await edit(pictured('one'), [append(pictured('one'))])).status).toBe('done')
  })

  test('is not refused for a colour that both files have', async () => {
    const both = [colored('FFEECC'), colored('ffeecc')] as const
    expect(textsOf(await contentOf(await made(both[0], append(both[1])))).join('')).toBe('xyzxyz')
  })

  test('a damaged file fails to open, and says which edit gave it', async () => {
    const damaged = withParts(xyz, { [MAIN]: '<w:document' })
    expect(await edit(abc, [say(0, 'A'), append(damaged)])).toMatchObject({
      status: 'failed',
      step: 'open',
      edit: 1,
    })
  })

  test('is told in the list of what is possible', async () => {
    const { docx } = await capabilities()
    const found = docx.find(({ op }) => op === 'append_document')
    expect(found).toMatchObject({
      supported: true,
      creates: 'document',
      fields: { required: ['op', 'bytes'] },
      usage: expect.stringContaining('{"created": name, "block": number in that file}'),
    })
    const { limits } = found as { limits: string }
    for (const told of [
      /macros/,
      /sub-document/,
      /color or background/,
      /embedded font/,
      /default distance of tab stops/,
      /older versions of Word.* can move the page breaks/,
      /not listed in a table of contents of the first file/,
      /properties, its protection, its data for a mail merge, its AutoText, its printer settings/,
    ])
      expect(limits).toMatch(told)
  })
})

describe('the check', () => {
  const second = documentOf(
    paragraph(run('Head'), '<w:pStyle w:val="Heading1"/>'),
    paragraph(run('red', '<w:color w:val="FF0000"/>')),
    paragraph(pictureOf(100)),
    paragraph(field('PAGE', '1')),
    sheet('<w:cols w:num="2" w:space="425"/>'),
  )
  const inMain = (was: RegExp | string, now: string) => (file: Uint8Array) =>
    withParts(file, { [MAIN]: (xml) => xml.replace(was, now) })
  const theirs = /The second file was not carried over/

  test.each<[string, (file: Uint8Array) => Uint8Array, RegExp]>([
    [
      'a paragraph of the second file',
      inMain(/<w:p>(?:(?!<w:p>)[\s\S])*?Head[\s\S]*?<\/w:p>/, ''),
      theirs,
    ],
    ['the style of a heading', inMain(/<w:pStyle w:val="Heading1"\/>(?=[\s\S]*Head)/, ''), theirs],
    ['the colour of text', inMain('<w:color w:val="FF0000"/>', ''), theirs],
    ['a picture', inMain(/<w:drawing>[\s\S]*?<\/w:drawing>/, ''), theirs],
    ['the columns of its page', inMain('<w:cols w:num="2" w:space="425"/>', ''), theirs],
    ['words of the first file', inMain('>b<', '>B<'), /The first file is not as it was: block 1/],
    [
      'a style of the first file',
      (file) =>
        withParts(file, { 'word/styles.xml': (xml) => xml.replace('w:val="36"', 'w:val="37"') }),
      /The first file is not as it was/,
    ],
    [
      'the bytes of a picture',
      (file) => withParts(file, { 'word/media/image4.png': (was) => `${was}x` }),
      theirs,
    ],
  ])('refuses a joined file that lost %s', async (_, joined, reason) => {
    expect(await edit(abc, [say(0, 'A'), append(second)], { joined })).toMatchObject({
      status: 'failed',
      step: 'check',
      edit: 1,
      reason: expect.stringMatching(reason),
    })
  })

  test('refuses a saved file that lost something of the second one', async () => {
    const answer = await edit(abc, [append(second, 'more'), say(0, 'A')], (saved) =>
      withParts(saved, { [MAIN]: (xml) => xml.replace(/<w:drawing>[\s\S]*?<\/w:drawing>/, '') }),
    )
    expect(answer).toMatchObject({ status: 'failed', step: 'check' })
  })

  test('refuses edits that lose something before the file is appended', async () => {
    let saves = 0
    const answer = await edit(reviewed, [say(0, 'A'), append(xyz)], (saved) =>
      saves++
        ? saved
        : withParts(saved, {
            'word/comments.xml': (xml) => xml.replace(/<w:comment [\s\S]*<\/w:comment>/, ''),
          }),
    )
    expect(answer).toMatchObject({ status: 'failed', step: 'check' })
  })
})
