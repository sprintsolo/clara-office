import { execFileSync } from 'node:child_process'
import { randomFillSync } from 'node:crypto'
import {
  chmodSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join, relative } from 'node:path'
import { deserialize, serialize } from 'node:v8'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { expect } from '@playwright/test'
import { PDFDocument } from 'pdf-lib'
import { PNG } from 'pngjs'
import { encryptOoxml } from '../../../packages/electron-utils/src/ooxml-encryption'
import { buildFiles, pack } from '../../library/files/build.mjs'
import type { EditAnswer, EditRequest } from '../../library/files/contract'
import type { Place, RenderAnswer } from '../../library/render/contract'
import { read } from './printed'
import { changed, type Library, nothing, ofThisMachine, sample, test } from './render-package'

test.beforeEach(() => test.slow())
test.afterEach(({ library }) => expect(library.left()).toEqual(nothing))

const withoutSpaces = (text: string) => text.replace(/\s/g, '')
const NUMBER_OF_PAGE = /-\d+\/\d+-/

function textsOf(name: string): string[] {
  const parts = Object.entries(unzipSync(sample(name)))
  return parts
    .filter(([part]) => /^(?:ppt\/slides\/slide\d+|word\/document)\.xml$/.test(part))
    .flatMap(([, bytes]) => [...strFromU8(bytes).matchAll(/<[aw]:t(?:\s[^>]*)?>([^<]*)</g)])
    .map(([, text]) => withoutSpaces(text!.replaceAll('&amp;', '&')))
    .filter(Boolean)
}

for (const [name, pages] of [
  ['plan.pptx', 3],
  ['korean.pptx', 7],
  ['report.docx', 4],
  ['reviewed.docx', 1],
  ['long-text.docx', 113],
  ['long.docx', 120],
] as const)
  test(`${name} becomes a PDF with its text`, async ({ library }) => {
    const answer = await library.rendered({ source: sample(name), as: 'pdf' })
    expect(answer.files).toHaveLength(1)
    const [{ bytes, page }] = answer.files as [(typeof answer.files)[number]]
    expect(page).toBeNull()
    const { sizes, texts } = await read(Buffer.from(bytes))
    expect(sizes).toHaveLength(pages)
    expect((await PDFDocument.load(bytes)).getTitle()).toBe('')
    const printed = texts.map((text) => withoutSpaces(text).replace(NUMBER_OF_PAGE, '')).join('')
    expect(textsOf(name).filter((text) => !printed.includes(text))).toEqual([])
  })

async function picturesOf(library: Library, name: string, places: readonly Place[]) {
  const answer = await library.rendered({ source: sample(name), as: { pictures: places } })
  for (const { bytes } of answer.files)
    expect(Buffer.from(bytes.subarray(0, 8)).toString('latin1')).toBe('\x89PNG\r\n\x1a\n')
  return answer.files.map(({ page, shows }) => ({ page, shows }))
}

test('only the slides that hold a place become pictures', async ({ library }) => {
  const second = { page: 1, shows: [{ slide: 1 }] }
  expect(await picturesOf(library, 'plan.pptx', [{ slide: 1, el: 'e_4' }])).toEqual([second])
  expect(
    await picturesOf(library, 'plan.pptx', [
      { slide: 2 },
      { slide: 1 },
      { part: 'ppt/slides/slide2.xml' },
    ]),
  ).toEqual([second, { page: 2, shows: [{ slide: 2 }] }])
})

test('a picture shows the slide that it says', async ({ library }) => {
  const { files } = await library.rendered({
    source: sample('plan.pptx'),
    as: { pictures: [{ slide: 1 }] },
  })
  const { width, height, data } = PNG.sync.read(Buffer.from(files[0]!.bytes))
  const at = (x: number, y: number) => {
    const start = 4 * (Math.floor(y * height) * width + Math.floor(x * width))
    return [...data.subarray(start, start + 3)]
  }
  const colours = { field: at(0.57, 0.55), circle: at(0.7, 0.646), paper: at(0.9, 0.9) }
  expect(colours).toEqual({ field: [47, 111, 219], circle: [255, 211, 77], paper: [255, 255, 255] })
})

test('only the pages that hold a place become pictures', async ({ library }) => {
  const pages = async (...places: Place[]) => {
    const files = await picturesOf(library, 'report.docx', places)
    return files.map(({ page }) => page)
  }
  const all = await picturesOf(library, 'report.docx', [{ part: 'word/header1.xml' }])
  expect(all.map(({ page }) => page)).toEqual([0, 1, 2, 3])
  const row: Place = { block: 33, row: 2 }
  const holding = all.filter(({ shows }) => shows.some((place) => sameAs(place, row)))
  expect(await pages(row)).toEqual(holding.map(({ page }) => page))
  expect(holding).toHaveLength(1)
  expect(await pages({ part: 'word/footnotes.xml' })).toEqual([0, 1])
})

const sameAs = (a: Place, b: Place) => JSON.stringify(a) === JSON.stringify(b)

test('a table that goes on over a page is on both, and each row where it is seen', async ({
  library,
}) => {
  const source = withBody(tallTable)
  const answer = await library.rendered({ source, as: { pictures: [{ block: 0 }] } })
  const rows = answer.files.map(({ shows }) =>
    shows.flatMap((place) => ('block' in place && place.block === 0 ? [place.row!] : [])),
  )
  expect(rows.length).toBeGreaterThan(1)
  expect(rows.flat()).toEqual([...Array(60).keys()])
})

const withBody = (body: string, change: (parts: Record<string, string>) => void = () => {}) =>
  changed('report.docx', (parts) => {
    parts['word/document.xml'] = parts['word/document.xml']!.replace(
      /(<w:body>).*(<w:sectPr\b(?!.*<w:sectPr\b).*<\/w:body>)/s,
      (_, start, end) => `${start}${body}${end}`,
    )
    change(parts)
  })

const tableRow = (_: unknown, number: number) =>
  `<w:tr><w:tc><w:tcPr><w:tcW w:w="4000" w:type="dxa"/></w:tcPr><w:p><w:r><w:t>Row ${number}</w:t></w:r></w:p></w:tc></w:tr>`
const tallTable = `<w:tbl><w:tblPr><w:tblW w:w="4000" w:type="dxa"/></w:tblPr><w:tblGrid><w:gridCol w:w="4000"/></w:tblGrid>${Array.from({ length: 60 }, tableRow).join('')}</w:tbl><w:p/>`

test('the pages of a longer document are read to the last one', async ({ library }) => {
  const count = 600
  const line = (number: number, fonts = '') =>
    `<w:p><w:r><w:rPr>${fonts}</w:rPr><w:t>Line ${number}. 줄</w:t></w:r></w:p>`
  const absent =
    '<w:rFonts w:ascii="Absent Latin" w:hAnsi="Absent Latin" w:eastAsia="없는 한글 글꼴"/>'
  const lines = Array.from({ length: count - 1 }, (_, number) => line(number))
  const source = withBody([...lines, line(count - 1, absent)].join(''))
  const pdf = await library.rendered({ source, as: 'pdf' })
  const { texts } = await read(Buffer.from(pdf.files[0]!.bytes))
  expect(texts.length).toBeGreaterThan(10)
  const linesOn = (page: number) =>
    [...withoutSpaces(texts[page]!).matchAll(/Line(\d+)\./g)].map(([, block]) => ({
      block: Number(block),
    }))
  const last = texts.length - 1
  const middle = texts.length - 2
  const pictures = await library.rendered({
    source,
    as: { pictures: [last, 0, middle].map((page) => linesOn(page)[0]!) },
  })
  expect(pictures.files.map(({ page, shows }) => ({ page, shows }))).toEqual(
    [0, middle, last].map((page) => ({ page, shows: linesOn(page) })),
  )
  const wanted = pdf.substitutedFonts.map((each) => each.wanted)
  expect(wanted.filter((name) => name === 'Absent Latin')).toHaveLength(1)
  expect(wanted.filter((name) => name === '없는 한글 글꼴')).toHaveLength(1)
})

test('nothing but the file is on a page, and pages of another size are read as well', async ({
  library,
}) => {
  const landscape =
    '<w:p><w:pPr><w:sectPr><w:pgSz w:w="16838" w:h="11906" w:orient="landscape"/></w:sectPr></w:pPr><w:r><w:t>Wide</w:t></w:r></w:p>'
  const source = withBody(`${landscape}<w:p><w:r><w:t>Tall</w:t></w:r></w:p>`, (parts) => {
    for (const part of ['header1', 'footer1'])
      parts[`word/${part}.xml`] = parts[`word/${part}.xml`]!.replace(/<w:p>.*<\/w:p>/s, '<w:p/>')
  })
  const { files } = await library.rendered({ source, as: 'pdf' })
  const { texts } = await read(Buffer.from(files[0]!.bytes))
  expect(texts.map(withoutSpaces)).toEqual(['Wide', 'Tall'])
  const pictures = await library.rendered({ source, as: { pictures: [{ block: 1 }] } })
  expect(pictures.files.map(({ page, shows }) => ({ page, shows }))).toEqual([
    { page: 1, shows: [{ block: 1 }] },
  ])
})

test('the rows of a table are counted right where GenOffice leaves some out', async ({
  library,
}) => {
  const cell = '<w:tc><w:p><w:r><w:t>x</w:t></w:r></w:p></w:tc>'
  const count = 900
  const rows = Array.from({ length: count }, () => `<w:tr>${cell.repeat(6)}</w:tr>`).join('')
  const grid = '<w:gridCol w:w="1200"/>'.repeat(6)
  const source = withBody(
    `<w:tbl><w:tblPr><w:tblW w:w="7200" w:type="dxa"/><w:tblLayout w:type="fixed"/></w:tblPr><w:tblGrid>${grid}</w:tblGrid>${rows}</w:tbl><w:p/>`,
  )
  const { files } = await library.rendered({ source, as: 'pdf' })
  const seen = files[0]!.shows.flatMap((place) => ('row' in place ? [place.row] : []))
  expect(seen).toEqual([...Array(count).keys()])
})

test('a picture that a header links to is named by the part, whatever its name', async ({
  library,
}) => {
  const source = withBody('<w:p><w:r><w:t>Text</w:t></w:r></w:p>', (parts) => {
    const picture = /<w:drawing>(?:(?!<w:drawing>).)*<a:blip.*?<\/w:drawing>/s.exec(
      strFromU8(unzipSync(sample('report.docx'))['word/document.xml']!),
    )![0]
    parts['word/header1.xml'] = parts['word/header1.xml']!.replace(
      '</w:hdr>',
      `<w:p><w:r>${picture.replace(/r:embed="[^"]*"/, 'r:link="rId1"')}</w:r></w:p></w:hdr>`,
    )
    parts['word/_rels/header1.xml.rels'] =
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="images/100% done.png" TargetMode="External"/></Relationships>'
  })
  const { leftOut } = await library.rendered({ source, as: 'pdf' })
  expect(leftOut).toEqual([
    { place: { part: 'word/header1.xml' }, what: expect.stringContaining('linked') },
  ])
})

test('the places that are not in the file are named', async ({ library }) => {
  const files: [string, Place, Place[]][] = [
    [
      'plan.pptx',
      { slide: 1 },
      [
        { slide: 3 },
        { slide: 1, el: 'e_99' },
        { slide: 1, row: 0 },
        { part: 'ppt/slides/slide2.xml', el: 'e_99' },
        { block: 0 },
      ],
    ],
    [
      'korean.pptx',
      { slide: 0, el: 'e_8', row: 0, col: 0 },
      [
        { slide: 0, el: 'e_8', row: 99 },
        { slide: 0, el: 'e_8', col: 99 },
        { slide: 0, el: 'e_2', row: 0 },
      ],
    ],
    [
      'report.docx',
      { block: 1 },
      [
        { block: 999 },
        { block: 1, row: 0 },
        { block: 33, row: 99 },
        { block: 33, row: 0, col: 99 },
        { part: 'word/header9.xml' },
      ],
    ],
  ]
  for (const [name, place, missing] of files)
    expect(
      await library.answer({ source: sample(name), as: { pictures: [place, ...missing] } }),
    ).toMatchObject({ status: 'failed', edit: null, step: 'address', places: missing })
})

const EDIT = `
import { readFileSync } from 'node:fs'
import { deserialize, serialize } from 'node:v8'
const { edit } = (await import(process.argv[1])).default
process.stdout.write(serialize(await edit(deserialize(readFileSync(0)))))
`

async function editedBy(library: { folder: string; node: string }, request: EditRequest) {
  const editing = mkdtempSync(join(library.folder, 'files-'))
  await buildFiles(editing)
  const program = ['--input-type=module', '--eval', EDIT, join(editing, 'index.cjs')]
  const written = execFileSync(library.node, program, { input: serialize(request) })
  rmSync(editing, { recursive: true })
  const edited = deserialize(written) as EditAnswer
  if (edited.status !== 'done') throw new Error(edited.reason)
  return edited
}

const LONGER_THAN_GENOFFICE_WAITS_MS = 4000

const GENOFFICE_PUTS_VISUALS_AFTER_MS = 100

const PUTS_VISUALS_LATE = `{
  const { setTimeout } = window
  window.setTimeout = (run, ms, ...rest) =>
    setTimeout(run, ms === ${GENOFFICE_PUTS_VISUALS_AFTER_MS} ? ${LONGER_THAN_GENOFFICE_WAITS_MS} : ms, ...rest)
}`

const READS_PICTURES_LATE = `{
  const slowDown = () => {
    if (!window.desktopApi) return setTimeout(slowDown)
    const { readWorkbookMedia } = window.desktopApi
    window.desktopApi.readWorkbookMedia = async (request) => {
      await new Promise((resolve) => setTimeout(resolve, ${LONGER_THAN_GENOFFICE_WAITS_MS}))
      return readWorkbookMedia(request)
    }
  }
  slowDown()
}`

function withShapeFilledByPicture(): Uint8Array {
  const DRAWING = 'http://schemas.openxmlformats.org/drawingml/2006'
  const OFFICE = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
  const shape = `<oneCellAnchor><from><col>3</col><colOff>0</colOff><row>20</row><rowOff>0</rowOff></from>
    <ext cx="900000" cy="900000"/><sp macro="" textlink=""><nvSpPr><cNvPr id="7" name="Shape 7"/><cNvSpPr/></nvSpPr>
    <spPr xmlns:a="${DRAWING}/main"><a:xfrm><a:off x="0" y="0"/><a:ext cx="900000" cy="900000"/></a:xfrm>
    <a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:blipFill><a:blip xmlns:r="${OFFICE}" r:embed="rId9"/>
    <a:stretch><a:fillRect/></a:stretch></a:blipFill></spPr></sp><clientData/></oneCellAnchor>`
  const workbook = changed('sales.xlsx', (parts) => {
    const put = (part: string, before: string, text: string) => {
      parts[part] = parts[part]!.replace(before, `${text}${before}`)
    }
    put('xl/drawings/drawing1.xml', '</wsDr>', shape)
    put(
      'xl/drawings/_rels/drawing1.xml.rels',
      '</Relationships>',
      `<Relationship Id="rId9" Type="${OFFICE}/image" Target="../media/image1.png"/>`,
    )
    put('[Content_Types].xml', '<Override', '<Default Extension="png" ContentType="image/png"/>')
  })
  const picture = PNG.sync.write(new PNG({ width: 8, height: 8, fill: true }))
  return zipSync({ ...unzipSync(workbook), 'xl/media/image1.png': new Uint8Array(picture) })
}

async function renderedWith(
  library: Library,
  [editor, script]: readonly ['docs.html' | 'sheets.html', string],
  request: Parameters<Library['rendered']>[0],
) {
  const pages = join(library.installed, 'pages')
  const [page, added] = [join(pages, editor), join(pages, 'added.js')]
  const original = readFileSync(page, 'utf8')
  writeFileSync(added, script)
  writeFileSync(page, original.replace('<script', '<script src="./added.js"></script><script'))
  try {
    return await library.rendered(request)
  } finally {
    writeFileSync(page, original)
    rmSync(added)
  }
}

for (const [what, script] of [
  ['puts the charts on a sheet', PUTS_VISUALS_LATE],
  ['reads the pictures', READS_PICTURES_LATE],
] as const)
  test(`nothing is missing on a sheet when a busy computer ${what} late`, async ({ library }) => {
    const { files, leftOut } = await renderedWith(library, ['sheets.html', script], {
      source: withShapeFilledByPicture(),
      as: { pictures: 'all' },
    })
    expect(files.map(({ shows }) => shows)).toEqual([
      [{ sheet: '매출', range: 'A1:F37' }],
      [{ sheet: '요약', range: 'A1:I25' }],
      [{ sheet: '요약', range: 'J1:L25' }],
    ])
    expect(leftOut).toEqual([])
  })

test('the chart of the sheet that was open when the workbook was saved is not missing', async ({
  library,
}) => {
  const source = changed('sales.xlsx', (parts) => {
    parts['xl/workbook.xml'] = parts['xl/workbook.xml']!.replace('activeTab="0"', 'activeTab="1"')
  })
  const { files, leftOut } = await library.rendered({ source, as: { pictures: 'all' } })
  expect(files.map(({ shows }) => shows)).toEqual([
    [{ sheet: '매출', range: 'A1:F37' }],
    [{ sheet: '요약', range: 'A1:I16' }],
    [{ sheet: '요약', range: 'J1:L16' }],
  ])
  expect(leftOut).toEqual([])
})

const FONT_COMES_WHILE_IT_LOOKS_LIKE_PRINT = `{
  const { setTimeout } = window
  const print = matchMedia('print')
  window.setTimeout = (run, ms, ...rest) =>
    print.matches ? queueMicrotask(() => run(...rest)) : setTimeout(run, ms, ...rest)
  const turn = new MessageChannel()
  turn.port1.onmessage = () => {
    if (print.matches) document.fonts.dispatchEvent(new Event('loadingdone'))
    turn.port2.postMessage(0)
  }
  turn.port2.postMessage(0)
}`

const FIRST_PRINT_LOSES_PAGES = `{
  const show = (display) => () => {
    for (const page of [...document.querySelectorAll('.pv-page')].slice(1))
      page.style.setProperty('display', display, 'important')
  }
  addEventListener('beforeprint', show('none'), { once: true })
  addEventListener('afterprint', show(''), { once: true })
}`

for (const [when, script] of [
  ['a font comes while it is printed', FONT_COMES_WHILE_IT_LOOKS_LIKE_PRINT],
  ['Chromium prints too few at first', FIRST_PRINT_LOSES_PAGES],
] as const)
  test(`no page of a Word file is lost when ${when}`, async ({ library }) => {
    const { files } = await renderedWith(library, ['docs.html', script], {
      source: sample('report.docx'),
      as: 'pdf',
    })
    expect((await read(Buffer.from(files[0]!.bytes))).sizes).toHaveLength(4)
  })

test('what an edit answers as "after" is a place for pictures of the new file', async ({
  library,
}) => {
  const table = { slide: 2, el: { created: 'table' } }
  const box = { x: 914_400, y: 914_400, cx: 5_486_400, cy: 1_371_600 }
  const picture = PNG.sync.write(new PNG({ width: 1, height: 1 }))
  const edited = await editedBy(library, {
    source: sample('plan.pptx'),
    edits: [
      { op: 'addBlankSlide', target: { slide: 0 } },
      { op: 'addTable', target: { slide: 2 }, rows: 2, cols: 2, offset: box, as: 'table' },
      { op: 'setTableColWidth', target: table, col: 1, wEmu: 1_828_800 },
      {
        op: 'addPicture',
        target: { slide: 2 },
        offset: box,
        bytes: `data:image/png;base64,${picture.toString('base64')}`,
      },
    ],
  })
  const places = edited.changes.flatMap(({ after }) => after ?? [])
  expect(places).toContainEqual({ slide: 3, el: expect.any(String), col: 1 })
  expect(places).toContainEqual({ part: expect.stringMatching(/^ppt\/media\//) })

  const source = edited.bytes
  const { files, leftOut } = await library.rendered({ source, as: { pictures: places } })
  expect(files.map(({ shows }) => shows)).toEqual([[{ slide: 1 }], [{ slide: 3 }]])
  expect(leftOut).toEqual([
    { place: { part: 'ppt/presentation.xml' }, what: 'part that no page holds' },
  ])
  expect(await library.answer({ source, as: { pictures: [{ slide: 0 }, table] } })).toMatchObject({
    status: 'failed',
    step: 'address',
    reason: expect.stringContaining('"after"'),
    places: [table],
  })
})

test('what an edit of a Word file answers as "after" leads to its pages', async ({ library }) => {
  const table = { blockIndexes: [19] }
  const { bytes: source, changes } = await editedBy(library, {
    source: sample('report.docx'),
    edits: [
      { op: 'insert_content', afterBlockIndex: 4, html: '<p>New</p>' },
      { op: 'insertTableColumn', target: table, col: 1 },
      { op: 'set_header_footer', kind: 'header', text: 'For all' },
      { op: 'insert_section_break', afterBlockIndex: 29, type: 'nextPage', as: 'plan' },
      { op: 'set_page_setup', section: { created: 'plan' }, orientation: 'landscape' },
      { op: 'insert_footnote', blockIndex: 3, text: 'Counted twice' },
      { op: 'add_comment', blockIndex: 36, comment: 'Sure?' },
      { op: 'set_properties', core: { title: 'Changed' } },
    ],
  })
  const placesOf = (index: number): Place[] =>
    changes.flatMap(({ edit, after }) => (edit === index && after ? [after] : []))
  const all = await library.rendered({ source, as: 'pdf' })
  const pages = await library.rendered({ source, as: { pictures: 'all' } })
  const showing = (...blocks: number[]) =>
    pages.files.flatMap(({ page, shows }) =>
      shows.some((place) => 'block' in place && blocks.includes(place.block)) ? [page] : [],
    )
  const pagesOf = async (pictures: Place[]) => {
    const { files, leftOut } = await library.rendered({ source, as: { pictures } })
    return { pages: files.map(({ page }) => page), leftOut }
  }
  const blocks = all.files[0]!.shows.flatMap((place) => ('block' in place ? [place.block] : []))
  const later = [...new Set(blocks)].filter((block) => block > 30)

  expect(placesOf(1)).toEqual([{ block: 20, col: 2 }])
  expect(placesOf(4)).toEqual([{ section: 1 }])
  expect(await pagesOf(placesOf(0))).toMatchObject({ pages: showing(5) })
  expect(await pagesOf(placesOf(1))).toMatchObject({ pages: showing(20) })
  expect(await pagesOf(placesOf(4))).toMatchObject({ pages: showing(...later) })
  expect(await pagesOf(placesOf(5))).toMatchObject({ pages: showing(3) })
  expect(await pagesOf(placesOf(6))).toMatchObject({ pages: showing(38) })
  const everywhere = await pagesOf(changes.flatMap(({ after }) => after ?? []))
  expect(everywhere).toEqual({
    pages: pages.files.map(({ page }) => page),
    leftOut: [{ place: { part: 'docProps/core.xml' }, what: 'part that no page holds' }],
  })
  const missing = [{ section: 9 }, { part: 'word/comments.xml', id: '99' }, { block: 20, col: 99 }]
  expect(await library.answer({ source, as: { pictures: missing } })).toMatchObject({
    status: 'failed',
    step: 'address',
    places: missing,
  })
})

test('comments on a slide are not printed, and the answer says so', async ({ library }) => {
  const comments = (type: string) => (parts: Record<string, string>) => {
    const relationships = 'ppt/slides/_rels/slide2.xml.rels'
    parts[relationships] = parts[relationships]!.replace(
      '</Relationships>',
      `<Relationship Id="rId99" Type="${type}" Target="../comments/comment1.xml"/></Relationships>`,
    )
    parts['ppt/comments/comment1.xml'] =
      '<p:cmLst xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:cm authorId="0" idx="1"><p:pos x="1" y="1"/><p:text>Check</p:text></p:cm></p:cmLst>'
  }
  for (const type of [
    'http://schemas.openxmlformats.org/officeDocument/2006/relationships/comments',
    'http://schemas.microsoft.com/office/2018/10/relationships/comments',
  ]) {
    const source = changed('plan.pptx', comments(type))
    const { leftOut } = await library.rendered({ source, as: 'pdf' })
    expect(leftOut).toEqual([{ place: { slide: 1 }, what: 'comment' }])
  }
})

const hideFirstSlide = (parts: Record<string, string>) => {
  const slide = 'ppt/slides/slide1.xml'
  parts[slide] = parts[slide]!.replace('<p:sld ', '<p:sld show="0" ')
}

test('a hidden slide is not printed, and the answer says so', async ({ library }) => {
  const source = changed('plan.pptx', hideFirstSlide)
  const places = [{ slide: 0 }, { slide: 1 }]
  const { files, leftOut } = await library.rendered({ source, as: { pictures: places } })
  expect(files.map(({ page, shows }) => ({ page, shows }))).toEqual([
    { page: 0, shows: [{ slide: 1 }] },
  ])
  expect(leftOut).toEqual([{ place: { slide: 0 }, what: 'hidden slide' }])
})

test('a comment is printed in the margin, and one without a place in the text is left out', async ({
  library,
}) => {
  const source = changed('reviewed.docx', (parts) => {
    parts['word/comments.xml'] = parts['word/comments.xml']!.replace(
      '</w:comments>',
      '<w:comment w:id="99" w:author="A"><w:p><w:r><w:t>Nowhere</w:t></w:r></w:p></w:comment></w:comments>',
    )
  })
  const { files, leftOut } = await library.rendered({ source, as: 'pdf' })
  const text = (await read(Buffer.from(files[0]!.bytes))).texts.join('')
  expect(text).toContain('Commented')
  expect(text).not.toContain('Nowhere')
  expect(leftOut).toEqual([{ place: { part: 'word/comments.xml' }, what: 'comment' }])
})

test('hidden text is not printed, and the answer says so', async ({ library }) => {
  const hidden = '<w:r><w:rPr><w:vanish/></w:rPr><w:t>Secret</w:t></w:r>'
  const source = withBody(
    `<w:p>${hidden}<w:r><w:t>Open</w:t></w:r></w:p><w:p><w:pPr><w:rPr><w:vanish/></w:rPr></w:pPr>${hidden}</w:p><w:p><w:r><w:t>End</w:t></w:r></w:p>`,
  )
  const { files, leftOut } = await library.rendered({ source, as: 'pdf' })
  expect(leftOut).toEqual([0, 1].map((block) => ({ place: { block }, what: 'hidden text' })))
  const text = (await read(Buffer.from(files[0]!.bytes))).texts.join('')
  expect(text).toContain('Open')
  expect(text).not.toContain('Secret')
})

test('the answer names the fonts that were replaced', async ({ library }) => {
  const { substitutedFonts } = await library.rendered({
    source: sample('korean.pptx'),
    as: { pictures: [{ slide: 4 }] },
  })
  const missing = substitutedFonts.filter(({ wanted }) => wanted === '없는 글꼴')
  expect(missing.length).toBeGreaterThan(0)
  expect(missing.map(({ used }) => used)).not.toContain('없는 글꼴')
})

function chromiumThat(library: Library, flags: string): string {
  const path = join(library.folder, 'chromium')
  writeFileSync(path, `#!/bin/sh\nexec "${ofThisMachine}" ${flags} "$@"\n`)
  chmodSync(path, 0o755)
  return path
}

const linkTo = (address: string, relationships: string) =>
  relationships.replace(/Target="[^"]*media\/[^"]*"/g, `Target="${address}" TargetMode="External"`)

const drawingWithPicture = (address: string) => ({
  drawing: `<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><xdr:oneCellAnchor><xdr:from><xdr:col>3</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>1</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from><xdr:ext cx="900000" cy="900000"/><xdr:pic><xdr:nvPicPr><xdr:cNvPr id="2" name="Picture"/><xdr:cNvPicPr/></xdr:nvPicPr><xdr:blipFill><a:blip r:link="rId1"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill><xdr:spPr><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr></xdr:pic><xdr:clientData/></xdr:oneCellAnchor></xdr:wsDr>`,
  relationships: `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="${address}" TargetMode="External"/></Relationships>`,
})

test('a picture on the web is not asked for', async ({ library }) => {
  let connections = 0
  const server = createServer((_, response) => response.end()).on('connection', () => connections++)
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = `http://127.0.0.1:${(server.address() as AddressInfo).port}/picture.png`
  const link = (part: string, relationships: string) => (parts: Record<string, string>) => {
    parts[relationships] = linkTo(address, parts[relationships]!)
    parts[part] = parts[part]!.replaceAll('r:embed=', 'r:link=')
  }
  const inSheet = (parts: Record<string, string>) => {
    const { drawing, relationships } = drawingWithPicture(address)
    parts['xl/drawings/drawing1.xml'] = drawing
    parts['xl/drawings/_rels/drawing1.xml.rels'] = relationships
  }
  const files = [
    ['plan.pptx', link('ppt/slides/slide2.xml', 'ppt/slides/_rels/slide2.xml.rels')],
    ['report.docx', link('word/document.xml', 'word/_rels/document.xml.rels')],
    ['sales.xlsx', inSheet],
  ] as const
  try {
    for (const [name, change] of files) {
      const log = join(library.folder, 'network.json')
      const chromium = chromiumThat(library, `--log-net-log="${log}"`)
      const source = changed(name, change)
      const { leftOut } = await library.rendered({ source, as: 'pdf' }, { chromium })
      expect(leftOut.map(({ what }) => what)).toContainEqual(
        expect.stringContaining('linked from another place'),
      )
      const { sent, hosts } = networkUse(log)
      expect(sent).toEqual([])
      expect(hosts).toContain('office.invalid')
      expect(hosts).not.toContain(new URL(address).host)
    }
  } finally {
    server.close()
  }
  expect(connections).toBe(0)
})

const SENT = [
  'TCP_CONNECT_ATTEMPT',
  'UDP_BYTES_SENT',
  'HOST_RESOLVER_DNS_TASK',
  'HOST_RESOLVER_SYSTEM_TASK',
]

function networkUse(log: string) {
  const { constants, events } = JSON.parse(readFileSync(log, 'utf8')) as {
    constants: { logEventTypes: Record<string, number> }
    events: { type: number; params?: { url?: string } }[]
  }
  const types = constants.logEventTypes
  expect(Object.keys(types)).toEqual(expect.arrayContaining(SENT))
  const urls = events.flatMap(({ params }) => (params?.url ? [new URL(params.url)] : []))
  const sent = SENT.filter((name) => events.some(({ type }) => type === types[name]))
  return { sent, hosts: [...new Set(urls.map(({ host }) => host).filter(Boolean))] }
}

test('no port is opened', async ({ library }) => {
  const { outcome } = library.start({ source: sample('report.docx'), as: 'pdf' })
  const isDrawing = () => library.processes().some(({ command }) => /--type=renderer/.test(command))
  await expect.poll(isDrawing, { timeout: 60_000 }).toBe(true)
  expect(listening(library.processes().map(({ pid }) => pid))).toEqual([])
  expect(listening([])).not.toEqual([])
  expect((await outcome).answer?.status).toBe('done')
})

function listening(pids: readonly string[]): string[] {
  const of = pids.length ? ['-a', '-p', pids.join(',')] : []
  try {
    const list = execFileSync('lsof', ['-nP', '-iTCP', '-sTCP:LISTEN', '-Fn', ...of], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    })
    return list.split('\n').filter((line) => line.startsWith('n'))
  } catch (error) {
    if ((error as { status?: number }).status === 1) return []
    throw error
  }
}

test('a limit ends the work', async ({ library }) => {
  const request = { source: sample('report.docx'), as: 'pdf' } as const
  for (const [limits, limit] of [
    [{ timeMs: 1 }, 'time'],
    [{ memoryMb: 300 }, 'memory'],
  ] as const) {
    expect(await library.answer(request, limits)).toMatchObject({ status: 'tooLarge', limit })
    expect(library.left()).toEqual(nothing)
  }
})

test('a file that unpacks to too much is too large', async ({ library }) => {
  const parts = Object.fromEntries(
    Array.from({ length: 20_000 }, (_, number) => [`ppt/media/${number}.txt`, new Uint8Array()]),
  )
  for (const name of ['plan.pptx', 'report.docx', 'sales.xlsx']) {
    const source = zipSync({ ...unzipSync(sample(name)), ...parts })
    expect(await library.answer({ source, as: 'pdf' })).toMatchObject({
      status: 'tooLarge',
      limit: 'size',
    })
  }
})

/** The deck with a picture of colors by chance, which no compression makes smaller. */
function withLargePicture(width: number, height: number): Uint8Array {
  const parts = unzipSync(sample('plan.pptx'))
  const name = Object.keys(parts).find((part) => part.endsWith('.png'))!
  const picture = new PNG({ width, height })
  randomFillSync(picture.data)
  parts[name] = new Uint8Array(PNG.sync.write(picture, { colorType: 2, deflateLevel: 1 }))
  return zipSync(parts, { level: 0 })
}

test('a deck prints pictures that are larger than Chromium takes with the page', async ({
  library,
}) => {
  const source = withLargePicture(5000, 4200)
  const as = { pictures: [{ part: 'ppt/media/image1.png' }] }
  const { files } = await library.rendered({ source, as }, { memoryMb: 8_192 })
  const { data } = PNG.sync.read(Buffer.from(files[0]!.bytes))
  const colors = new Set(new Uint32Array(data.buffer, data.byteOffset, data.length / 4))
  expect(colors.size).toBeGreaterThan(10_000)
})

test('a text on a slide that reads as the address of a picture is printed as it is', async ({
  library,
}) => {
  const text = 'data:image/png;base64,iVBORw0KGgo='
  const source = changed('plan.pptx', (parts) => {
    const slide = 'ppt/slides/slide1.xml'
    parts[slide] = parts[slide]!.replace(/(<a:t>)[^<]*/, `$1${text}`)
  })
  const { files } = await library.rendered({ source, as: 'pdf' })
  const { texts } = await read(Buffer.from(files[0]!.bytes))
  expect(withoutSpaces(texts.join(''))).toContain(text)
})

const notABrowser = ({ node }: Library) => ({ chromium: node })

test('a file that the browser does not take is too large before anything starts', async ({
  library,
}) => {
  const request = { source: withLargePicture(5300, 5000), as: 'pdf' } as const
  expect(await library.answer(request, notABrowser(library))).toMatchObject({
    status: 'tooLarge',
    limit: 'size',
  })
})

test('a large file of another kind is not taken for one that is too large', async ({ library }) => {
  const source = zipSync({ 'movie.bin': new Uint8Array(75 * 2 ** 20) }, { level: 0 })
  expect(await library.answer({ source, as: 'pdf' }, notABrowser(library))).toMatchObject({
    status: 'unsupported',
  })
})

test('a file is too large before anything starts only when its text can not fit', async ({
  library,
}) => {
  const slide = { 'ppt/slides/slide99.xml': new Uint8Array(32 * 2 ** 20) }
  const request = {
    source: zipSync({ ...unzipSync(sample('plan.pptx')), ...slide }),
    as: 'pdf',
  } as const
  const options = { ...notABrowser(library), memoryMb: 300 }
  expect(await library.answer(request, options)).toMatchObject({
    status: 'tooLarge',
    limit: 'memory',
  })
  const { error } = await library.start(request, { ...options, memoryMb: 400 }).outcome
  expect(error).toContain('did not start')
})

const isBrowser = ({ command }: { command: string }) =>
  command.includes('--remote-debugging-pipe') && !command.includes('--type=')

for (const [moment, signal, wasReached] of [
  ['before the browser starts', 'SIGINT', (library) => library.processes().length > 0],
  ['while the browser works', 'SIGINT', (library) => library.processes().some(isBrowser)],
  ['while the browser works', 'SIGKILL', (library) => library.processes().some(isBrowser)],
] as [string, NodeJS.Signals, (library: Library) => boolean][])
  test(`nothing is left when ${signal} ends the caller ${moment}`, async ({ library }) => {
    const { stop } = library.start({ source: sample('report.docx'), as: 'pdf' })
    await expect.poll(() => wasReached(library), { timeout: 60_000, intervals: [20] }).toBe(true)
    stop(signal)
    await expect.poll(() => library.left(), { timeout: 60_000 }).toEqual(nothing)
  })

test('a process that hangs does not outlive the caller', async ({ library }) => {
  const { stop } = library.start({ source: sample('report.docx'), as: 'pdf' })
  await expect.poll(() => library.processes().some(isBrowser), { timeout: 60_000 }).toBe(true)
  const { pid } = library.processes().find(({ command }) => command.includes('child.cjs'))!
  process.kill(Number(pid), 'SIGSTOP')
  stop('SIGKILL')
  await expect.poll(() => library.left(), { timeout: 60_000 }).toEqual(nothing)
})

test('nothing is left when the process ends just after the browser starts', async ({ library }) => {
  const { outcome } = library.start({ source: sample('report.docx'), as: 'pdf' })
  await expect
    .poll(() => library.processes().some(isBrowser), { timeout: 60_000, intervals: [20] })
    .toBe(true)
  const [main] = library.processes().filter(({ command }) => command.includes('child.cjs'))
  process.kill(Number(main!.pid), 'SIGKILL')
  expect((await outcome).answer).toMatchObject({ status: 'failed', step: 'crash' })
})

for (const name of ['report.docx', 'plan.pptx'])
  test(`a browser that ends too early for ${name} is named at once`, async ({ library }) => {
    const { outcome } = library.start({ source: sample(name), as: 'pdf' })
    const isDrawing = () =>
      library.processes().some(({ command }) => /--type=renderer/.test(command))
    await expect.poll(isDrawing, { timeout: 60_000 }).toBe(true)
    process.kill(Number(library.processes().find(isBrowser)!.pid), 'SIGKILL')
    const { answer, error } = await outcome
    const named = answer?.status === 'failed' ? answer.step : error
    expect(named).toMatch(/^crash$|did not start/)
  })

test('two files at the same time do not meet', async ({ library }) => {
  const answers = await Promise.all(
    ['plan.pptx', 'reviewed.docx'].map((name) =>
      library.rendered({ source: sample(name), as: 'pdf' }),
    ),
  )
  expect(answers.map(({ format }) => format)).toEqual(['pptx', 'docx'])
})

test('a Chromium that is missing or does not start is an error of the caller', async ({
  library,
}) => {
  const request = { source: sample('plan.pptx'), as: 'pdf' } as const
  const missing = await library.start(request, { chromium: '/nowhere/chromium' }).outcome
  expect(missing.error).toContain('There is no Chromium that can be started at "/nowhere/chromium"')
  const other = await library.start(request, { chromium: '/usr/bin/true' }).outcome
  expect(other.error).toContain('Chromium at "/usr/bin/true" did not start.')
})

test('the path of Chromium can start at the folder of the caller', async ({ library }) => {
  const chromium = relative(library.project, ofThisMachine)
  const { files } = await library.rendered({ source: sample('plan.pptx'), as: 'pdf' }, { chromium })
  expect(files).toHaveLength(1)
})

test('a place that is not a place is an error of the caller', async ({ library }) => {
  const as = { pictures: [null as unknown as Place] }
  const { error } = await library.start({ source: sample('plan.pptx'), as }).outcome
  expect(error).toContain('TypeError: "as" must be')
})

test('a version of Node.js before 26 is refused', async ({ library }) => {
  test.skip(Number.parseInt(process.versions.node) >= 26, 'The tests run on Node.js 26.')
  const request = { source: sample('plan.pptx'), as: 'pdf' } as const
  const { error } = await library.start(request, {}, process.execPath).outcome
  expect(error).toContain('clara-office-render needs Node.js 26 or later')
})

test('a file that can not be printed says why', async ({ library }) => {
  const damaged = changed('plan.pptx', (parts) => {
    parts['ppt/presentation.xml'] = '<p:presentation'
  })
  const damagedText = changed('report.docx', (parts) => {
    parts['word/document.xml'] = '<w:document'
  })
  const damagedCells = changed('sales.xlsx', (parts) => {
    parts['xl/worksheets/sheet1.xml'] = '<worksheet'
  })
  const allHidden = changed('plan.pptx', (parts) => {
    for (const number of [1, 2, 3])
      parts[`ppt/slides/slide${number}.xml`] = parts[`ppt/slides/slide${number}.xml`]!.replace(
        '<p:sld ',
        '<p:sld show="0" ',
      )
  })
  for (const [source, expected] of [
    [damagedCells, { status: 'failed', step: 'open' }],
    [strToU8('hello'), { status: 'unsupported' }],
    [damaged, { status: 'failed', step: 'open' }],
    [damagedText, { status: 'failed', step: 'open' }],
    [allHidden, { status: 'failed', step: 'save' }],
  ] satisfies [Uint8Array, Partial<RenderAnswer>][])
    expect(await library.answer({ source, as: 'pdf' })).toMatchObject(expected)
})

const PASSWORD = 'Aé 한글-7#pass'
const locked = (file: Uint8Array) =>
  new Uint8Array(encryptOoxml(Buffer.from(file.buffer, file.byteOffset, file.length), PASSWORD))

for (const name of ['report.docx', 'sales.xlsx'])
  test(`${name} with a password prints as without one, and nothing names the password`, async ({
    library,
  }) => {
    const toAHundredth = (_: string, value: unknown) =>
      typeof value === 'number' ? Math.round(value * 100) / 100 : value
    const printed = async ({ files }: { files: readonly { bytes: Uint8Array }[] }) =>
      JSON.parse(JSON.stringify(await read(Buffer.from(files[0]!.bytes)), toAHundredth)) as unknown
    const open = await library.rendered({ source: sample(name), as: 'pdf' })
    const { outcome } = library.start({
      source: locked(sample(name)),
      password: PASSWORD,
      as: 'pdf',
    })
    const seen: string[] = []
    let isRunning = true
    const looking = (async () => {
      while (isRunning) {
        seen.push(...processesAndFilesOf(library))
        await new Promise((resolve) => setTimeout(resolve, 250))
      }
    })()
    const { answer } = await outcome
    isRunning = false
    await looking
    if (answer?.status !== 'done') throw new Error(JSON.stringify(answer))
    expect(await printed(answer)).toEqual(await printed(open))
    expect({ ...answer, files: null }).toEqual({ ...open, files: null })
    expect(seen.join('\n')).toContain('--type=renderer')
    for (const encoding of ['latin1', 'utf16le'] as const)
      expect(seen.join('\n')).not.toContain(
        Buffer.from(PASSWORD, encoding === 'latin1' ? 'utf8' : encoding).toString('latin1'),
      )
  })

function processesAndFilesOf({ temporary, installed }: Library): string[] {
  const all = execFileSync('ps', ['axeww', '-o', 'command='], {
    encoding: 'latin1',
    maxBuffer: 1 << 26,
  })
  const processes = all
    .split('\n')
    .filter((line) => line.includes(installed) || line.includes(temporary))
  const files = readdirSync(temporary, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .flatMap((entry) => {
      try {
        return readFileSync(join(entry.parentPath, entry.name), 'latin1')
      } catch {
        return []
      }
    })
  return [...processes, ...files]
}

test('a file with a password says what is wrong before the browser starts', async ({ library }) => {
  const answer = (source: Uint8Array, password?: string, options = {}) =>
    library.answer({ source, password, as: 'pdf' }, { ...notABrowser(library), ...options })
  for (const name of ['report.docx', 'sales.xlsx']) {
    const source = locked(sample(name))
    const reason = expect.any(String)
    expect(await answer(source)).toEqual({ status: 'locked', password: 'missing', reason })
    expect(await answer(source, 'another')).toEqual({ status: 'locked', password: 'wrong', reason })
  }
  expect(await answer(locked(sample('plan.pptx')), PASSWORD)).toEqual({
    status: 'unsupported',
    edit: null,
    reason: 'The file is protected with a password.',
  })
  const { error } = await library.start({
    source: sample('report.docx'),
    password: 7 as unknown as string,
    as: 'pdf',
  }).outcome
  expect(error).toBe('TypeError: "password" must be a string')
})

test('a file with a password has the limits of the same file without one', async ({ library }) => {
  const text = { 'word/document2.xml': new Uint8Array(96 * 2 ** 20) }
  const picture = { 'word/media/image99.png': new Uint8Array(75 * 2 ** 20) }
  const report = unzipSync(sample('report.docx'))
  for (const [file, limit] of [
    [zipSync({ ...report, ...text }), 'memory'],
    [zipSync({ ...report, ...picture }, { level: 0 }), 'size'],
  ] as const) {
    const options = { ...notABrowser(library), memoryMb: limit === 'memory' ? 900 : 4096 }
    const open = await library.answer({ source: file, as: 'pdf' }, options)
    expect(open).toMatchObject({ status: 'tooLarge', limit })
    const request = { source: locked(file), password: PASSWORD, as: 'pdf' } as const
    expect(await library.answer(request, options)).toEqual(open)
  }
})

test('the packages have the same version, and only this one has pages', async ({ library }) => {
  const manifest = (folder: string) =>
    JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8')) as Record<string, unknown>
  const editing = mkdtempSync(join(library.folder, 'files-'))
  await buildFiles(editing)
  const own = manifest(library.installed)
  expect(own.name).toBe('clara-office-render')
  expect(own.version).toBe(manifest(editing).version)
  for (const published of [own, manifest(editing)]) expect(published).not.toHaveProperty('private')
  expect(own.description).toContain('A port of GenOffice')

  const { file } = pack(editing, editing)
  const names = execFileSync('tar', ['-tzf', file], { encoding: 'utf8' }).trim().split('\n')
  expect(names.filter((name) => /\.html$|playwright|pages\/|pdfium/i.test(name))).toEqual([
    'package/RUST-STANDARD-LIBRARY.html',
    'package/pdfium.wasm',
  ])
  const programs = readdirSync(editing).filter((name) => name.endsWith('.cjs'))
  expect(programs).toContain('index.cjs')
  for (const program of programs)
    expect(readFileSync(join(editing, program), 'utf8')).not.toMatch(/playwright|react-dom/)
  rmSync(editing, { recursive: true })
})

test('the licenses are in the package', async ({ library }) => {
  const text = (name: string) => readFileSync(join(library.installed, name), 'utf8')
  expect(text('LICENSE')).toContain('Apache License')
  expect(text('NOTICE')).toContain('https://github.com/genspark-ai/genoffice')
  const notices = text('THIRD-PARTY-NOTICES.txt')
  for (const name of ['playwright-core', '@embedpdf/pdfium', 'pdf-lib', 'react-dom', 'Carlito'])
    expect(notices).toContain(name)
  for (const name of ['officecrypto-tool', 'cfb', 'crypto-js', 'xml2js', 'sax', 'xmlbuilder'])
    expect(notices).toMatch(new RegExp(`^${name} `, 'm'))
  expect(notices).not.toContain('hunspell-dict-ko')
  expect(text('node_modules/playwright-core/LICENSE')).toContain('Apache License')
  const pages = readdirSync(join(library.installed, 'pages'))
  expect(pages.filter((name) => name.endsWith('.html')).sort()).toEqual([
    'docs.html',
    'sheets.html',
    'slides.html',
  ])
  expect(realpathSync(library.installed)).toBe(library.installed)
})
