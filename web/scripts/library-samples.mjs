/** Files of many sizes for measure-library.mjs, the same bytes each time. */
import { readFileSync } from 'node:fs'
import { crc32, deflateSync } from 'node:zlib'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'

const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const LINKS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const PACKAGE = 'http://schemas.openxmlformats.org/package/2006'
const SHEETS = 'application/vnd.openxmlformats-officedocument.spreadsheetml'
const WORDS =
  '물류 센터 입고 출고 재고 처리 시간 지난해 같은 기간 늘어난 물량 하반기 목표 오배송 선반 구역 직원 교육 비용 예산 승인 보고서 계획 결과 평균 최대 고객 주문 반품 창고 배송 report plan stock order cost budget review team week month'.split(
    ' ',
  )

function randomFrom(seed) {
  let state = seed
  return (below) => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return Math.floor((state / 2 ** 32) * below)
  }
}
const times = (count, make) => Array.from({ length: count }, (_, at) => make(at))
const zipped = (parts) =>
  zipSync(
    Object.fromEntries(
      Object.entries(parts).map(([name, part]) => [
        name,
        typeof part === 'string' ? strToU8(part) : part,
      ]),
    ),
    { mtime: new Date(2026, 0, 1) },
  )
const sampleParts = (name) =>
  unzipSync(readFileSync(new URL(`../tests/samples/${name}`, import.meta.url)))

const letters = (column) =>
  (column >= 26 ? letters(Math.floor(column / 26) - 1) : '') +
  String.fromCharCode(65 + (column % 26))

const columns = 10
/**
 * A sheet with a heading row, and a second one that adds up its columns. The rows hold numbers,
 * texts that differ, or numbers with two formulas at the end.
 */
function workbook({ rows, kind, seed = 7 }) {
  const random = randomFrom(seed)
  const strings = times(columns, (at) => `항목 ${at + 1}`)
  const text = () => {
    strings.push(
      `${times(3 + random(4), () => WORDS[random(WORDS.length)]).join(' ')} ${strings.length}`,
    )
    return strings.length - 1
  }
  const body = [
    `<row r="1">${times(columns, (at) => `<c r="${letters(at)}1" t="s" s="1"><v>${at}</v></c>`).join('')}</row>`,
  ]
  const totals = Array(columns).fill(0)
  const inputs = kind === 'formulas' ? columns - 2 : columns
  for (let row = 2; row <= rows + 1; row++) {
    const cells = []
    let sum = 0
    for (let at = 0; at < inputs; at++) {
      if (kind === 'texts' && at < columns / 2) {
        cells.push(`<c r="${letters(at)}${row}" t="s"><v>${text()}</v></c>`)
        continue
      }
      const value = random(1_000_000)
      sum += value
      totals[at] += value
      cells.push(`<c r="${letters(at)}${row}" s="2"><v>${value}</v></c>`)
    }
    if (kind === 'formulas') {
      const [last, first, second] = [letters(inputs - 1), letters(inputs), letters(inputs + 1)]
      cells.push(
        `<c r="${first}${row}" s="2"><f>SUM(A${row}:${last}${row})</f><v>${sum}</v></c>`,
        `<c r="${second}${row}" s="2"><f>IF(${first}${row}&gt;1000,${first}${row}*2,0)</f><v>${sum > 1000 ? sum * 2 : 0}</v></c>`,
      )
      totals[inputs] += sum
      totals[inputs + 1] += sum > 1000 ? sum * 2 : 0
    }
    body.push(`<row r="${row}">${cells.join('')}</row>`)
  }
  const sheet = (inside) => `${HEAD}<worksheet xmlns="${MAIN}">${inside}</worksheet>`
  const added = totals.map(
    (total, at) =>
      `<row r="${at + 1}"><c r="A${at + 1}"><f>SUM(Data!${letters(at)}2:${letters(at)}${rows + 1})</f><v>${total}</v></c></row>`,
  )
  const sheets = ['Data', 'Sums']
  return zipped({
    '[Content_Types].xml': `${HEAD}<Types xmlns="${PACKAGE}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${SHEETS}.sheet.main+xml"/>${sheets.map((_, at) => `<Override PartName="/xl/worksheets/sheet${at + 1}.xml" ContentType="${SHEETS}.worksheet+xml"/>`).join('')}<Override PartName="/xl/styles.xml" ContentType="${SHEETS}.styles+xml"/><Override PartName="/xl/sharedStrings.xml" ContentType="${SHEETS}.sharedStrings+xml"/></Types>`,
    '_rels/.rels': `${HEAD}<Relationships xmlns="${PACKAGE}/relationships"><Relationship Id="rId1" Type="${LINKS}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    'xl/workbook.xml': `${HEAD}<workbook xmlns="${MAIN}" xmlns:r="${LINKS}"><sheets>${sheets.map((name, at) => `<sheet name="${name}" sheetId="${at + 1}" r:id="rId${at + 1}"/>`).join('')}</sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': `${HEAD}<Relationships xmlns="${PACKAGE}/relationships">${sheets.map((_, at) => `<Relationship Id="rId${at + 1}" Type="${LINKS}/worksheet" Target="worksheets/sheet${at + 1}.xml"/>`).join('')}<Relationship Id="rId8" Type="${LINKS}/styles" Target="styles.xml"/><Relationship Id="rId9" Type="${LINKS}/sharedStrings" Target="sharedStrings.xml"/></Relationships>`,
    'xl/styles.xml': `${HEAD}<styleSheet xmlns="${MAIN}"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/><xf numFmtId="3" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`,
    'xl/sharedStrings.xml': `${HEAD}<sst xmlns="${MAIN}" uniqueCount="${strings.length}">${strings.map((each) => `<si><t>${each}</t></si>`).join('')}</sst>`,
    'xl/worksheets/sheet1.xml': sheet(
      `<dimension ref="A1:${letters(columns - 1)}${rows + 1}"/><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols><col min="1" max="${columns}" width="14" customWidth="1"/></cols><sheetData>${body.join('')}</sheetData>`,
    ),
    'xl/worksheets/sheet2.xml': sheet(`<sheetData>${added.join('')}</sheetData>`),
  })
}

/** A PNG of colors by chance, which no compression makes smaller. */
function picture(width, height, random) {
  const rows = Buffer.from(
    Uint32Array.from({ length: ((width * 3 + 1) * height) / 4 + 1 }, () => random(2 ** 32)).buffer,
  )
  for (let row = 0; row < height; row++) rows[row * (width * 3 + 1)] = 0
  const chunk = (name, data) => {
    const inside = Buffer.concat([Buffer.from(name), data])
    const [length, sum] = [Buffer.alloc(4), Buffer.alloc(4)]
    length.writeUInt32BE(data.length)
    sum.writeUInt32BE(crc32(inside))
    return Buffer.concat([length, inside, sum])
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width)
  header.writeUInt32BE(height, 4)
  header.set([8, 2], 8)
  return Buffer.concat([
    Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(rows.subarray(0, (width * 3 + 1) * height), { level: 0 })),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

/** Paragraphs of about 100 characters with a heading in every 20 and a table in every 100. */
function document({ paragraphs, pictures = 0, seed = 7 }) {
  const random = randomFrom(seed)
  const parts = sampleParts('report.docx')
  const xml = strFromU8(parts['word/document.xml'])
  const words = (count) => times(count, () => WORDS[random(WORDS.length)]).join(' ')
  const line = (text, look = '') =>
    `<w:p>${look && `<w:pPr>${look}</w:pPr>`}<w:r><w:t xml:space="preserve">${text}</w:t></w:r></w:p>`
  const cell = (text) =>
    `<w:tc><w:tcPr><w:tcW w:w="2400" w:type="dxa"/></w:tcPr>${line(text)}</w:tc>`
  const table = () =>
    `<w:tbl><w:tblPr><w:tblW w:w="0" w:type="auto"/></w:tblPr><w:tblGrid>${'<w:gridCol w:w="2400"/>'.repeat(4)}</w:tblGrid>${times(5, () => `<w:tr>${times(4, () => cell(words(2))).join('')}</w:tr>`).join('')}</w:tbl>`
  const [shown] = /<w:p>(?:(?!<\/w:p>)[\s\S])*<pic:pic[\s\S]*?<\/w:p>/.exec(xml)
  const blocks = times(paragraphs, (at) =>
    at % 20 === 0
      ? line(`${at / 20 + 1}. ${words(3)}`, '<w:pStyle w:val="Heading1"/>')
      : at % 100 === 50
        ? table()
        : line(`${words(20 + random(12))}.`),
  )
  for (let at = 0; at < pictures; at++) {
    parts[`word/media/large${at}.png`] = picture(1200, 700, random)
    blocks.splice(
      ((at + 1) * blocks.length) / (pictures + 1),
      0,
      shown.replace(/r:embed="[^"]+"/g, `r:embed="large${at}"`),
    )
  }
  parts['word/_rels/document.xml.rels'] = strFromU8(parts['word/_rels/document.xml.rels']).replace(
    '</Relationships>',
    `${times(pictures, (at) => `<Relationship Id="large${at}" Type="${LINKS}/image" Target="media/large${at}.png"/>`).join('')}</Relationships>`,
  )
  const [end] = /<w:sectPr>(?:(?!<w:sectPr>)[\s\S])*<\/w:sectPr>(?=<\/w:body>)/.exec(xml)
  parts['word/document.xml'] = xml.replace(
    /<w:body>[\s\S]*<\/w:body>/,
    () => `<w:body>${blocks.join('')}${end}</w:body>`,
  )
  return zipped(parts)
}

/** Slides with a title and six lines, and pictures on them when there are any. */
function deck({ slides, pictures = 0, seed = 7 }) {
  const random = randomFrom(seed)
  const parts = sampleParts('plan.pptx')
  const words = (count) => times(count, () => WORDS[random(WORDS.length)]).join(' ')
  for (const name of Object.keys(parts))
    if (/^ppt\/(?:slides|charts|embeddings)\//.test(name)) delete parts[name]
  const box = (id, kind, lines) =>
    `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${kind} ${id}"/><p:cNvSpPr/><p:nvPr><p:ph ${kind === 'title' ? 'type="title"' : 'idx="1"'}/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:lstStyle/>${lines.map((text) => `<a:p><a:r><a:rPr lang="ko-KR"/><a:t>${text}</a:t></a:r></a:p>`).join('')}</p:txBody></p:sp>`
  const shown = (at) =>
    `<p:pic><p:nvPicPr><p:cNvPr id="9" name="Picture ${at}"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="rId2"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr><a:xfrm><a:off x="6000000" y="3200000"/><a:ext cx="2400000" cy="1400000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>`
  for (let at = 1; at <= slides; at++) {
    const hasPicture = at <= pictures
    if (hasPicture) parts[`ppt/media/large${at}.png`] = picture(1200, 700, random)
    parts[`ppt/slides/slide${at}.xml`] =
      `${HEAD}<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="${LINKS}" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>${box(2, 'title', [`${at}. ${words(3)}`])}${box(
        3,
        'body',
        times(6, () => words(8)),
      )}${hasPicture ? shown(at) : ''}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`
    parts[`ppt/slides/_rels/slide${at}.xml.rels`] =
      `${HEAD}<Relationships xmlns="${PACKAGE}/relationships"><Relationship Id="rId1" Type="${LINKS}/slideLayout" Target="../slideLayouts/slideLayout2.xml"/>${hasPicture ? `<Relationship Id="rId2" Type="${LINKS}/image" Target="../media/large${at}.png"/>` : ''}</Relationships>`
  }
  const change = (name, make) => (parts[name] = make(strFromU8(parts[name])))
  change('ppt/_rels/presentation.xml.rels', (xml) =>
    xml
      .replace(/<Relationship [^>]*Target="slides\/[^>]*>/g, '')
      .replace(
        '</Relationships>',
        `${times(slides, (at) => `<Relationship Id="slide${at + 1}" Type="${LINKS}/slide" Target="slides/slide${at + 1}.xml"/>`).join('')}</Relationships>`,
      ),
  )
  change('ppt/presentation.xml', (xml) =>
    xml.replace(
      /<p:sldIdLst>[\s\S]*<\/p:sldIdLst>/,
      `<p:sldIdLst>${times(slides, (at) => `<p:sldId id="${256 + at}" r:id="slide${at + 1}"/>`).join('')}</p:sldIdLst>`,
    ),
  )
  change('[Content_Types].xml', (xml) =>
    xml
      .replace(/<Override [^>]*PartName="\/ppt\/(?:slides|charts|embeddings)\/[^>]*>/g, '')
      .replace(
        '</Types>',
        `${times(slides, (at) => `<Override PartName="/ppt/slides/slide${at + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>`).join('')}</Types>`,
      ),
  )
  return zipped(parts)
}

const count = (number) => number.toLocaleString('en-US')
const append = (make) => () => [{ op: 'append_document', bytes: make() }]
const one = (edit) => () => [edit]
const cellOf = (rows) => ({
  op: 'set_cell',
  sheet: 'Data',
  address: `B${(rows >> 1) + 1}`,
  value: 5,
})
const rowOf = (rows) => [
  { op: 'insert_rows', sheet: 'Data', row: (rows >> 1) + 1, count: 1, as: 'new' },
  {
    op: 'set_range',
    sheet: 'Data',
    range: { created: 'new', range: 'A1:C1' },
    values: [[1, 2, 3]],
  },
]
const paragraphOf = (paragraphs) => ({
  op: 'insert_content',
  afterBlockIndex: paragraphs >> 1,
  html: '<p>새 문단이다.</p>',
})
const titleOf = (slides) => ({
  op: 'setText',
  target: { slide: slides >> 1, el: 'e_2' },
  paragraphs: [{ runs: [{ text: '새 제목' }] }],
})

const workbooks = [
  ...[1_000, 5_000, 10_000, 20_000, 50_000, 148_000].map((rows) => ({ kind: 'numbers', rows })),
  ...[1_000, 5_000, 10_000, 20_000, 50_000].map((rows) => ({ kind: 'texts', rows })),
  ...[1_000, 5_000, 10_000, 20_000, 50_000].map((rows) => ({ kind: 'formulas', rows })),
].map((given) => ({ name: `Excel, ${given.kind}, ${count(given.rows * 10)} cells`, given }))
const documents = [
  ...[100, 1_000, 3_000, 10_000].map((paragraphs) => ({ paragraphs })),
  { paragraphs: 300, pictures: 20 },
].map((given) => ({
  name: `Word, ${count(given.paragraphs)} paragraphs${given.pictures ? `, ${given.pictures} pictures` : ''}`,
  given,
}))
const decks = [...[10, 100, 300].map((slides) => ({ slides })), { slides: 40, pictures: 30 }].map(
  (given) => ({
    name: `PowerPoint, ${count(given.slides)} slides${given.pictures ? `, ${given.pictures} pictures` : ''}`,
    given,
  }),
)

const LINES_OF_A_PAGE = 45
const LATIN = WORDS.filter((word) => /^[a-z]+$/.test(word))
const lineBy = (random) => times(13, () => LATIN[random(LATIN.length)]).join(' ')
function pdf({ pages, seed, isScan, fields = 0 }) {
  const random = randomFrom(seed)
  const [width, height] = [1654, 2339]
  const packed = (data, entries = '') => {
    const bytes = deflateSync(data)
    return [`<< /Length ${bytes.length} /Filter /FlateDecode ${entries} >>\nstream\n`, bytes]
  }
  const scan = () => {
    const paper = Uint8Array.from({ length: width * height }, () => 250 + random(5))
    const entries = `/Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceGray /BitsPerComponent 8`
    return packed(paper, entries)
  }
  const lines = () => times(LINES_OF_A_PAGE, () => `(${lineBy(random)}) Tj T*`).join('\n')
  const firstField = 4 + pages * 3
  const onEachPage = fields / pages
  const refsFrom = (first, count) => times(count, (at) => `${first + at} 0 R`).join(' ')
  const form = fields
    ? `/AcroForm << /DA (/Helv 11 Tf 0 g) /DR << /Font << /Helv 3 0 R >> >> /Fields [${refsFrom(firstField, fields)}] >>`
    : ''
  const objects = [
    [`<< /Type /Catalog /Pages 2 0 R ${form} >>`],
    [
      `<< /Type /Pages /Count ${pages} /Kids [${times(pages, (at) => `${4 + at * 3} 0 R`).join(' ')}] >>`,
    ],
    ['<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'],
    ...times(pages, (at) => {
      const own = 4 + at * 3
      const resources = isScan ? `/XObject << /Scan ${own + 2} 0 R >>` : '/Font << /F 3 0 R >>'
      return [
        [
          `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents ${own + 1} 0 R /Resources << ${resources} >> /Annots [${refsFrom(firstField + at * onEachPage, onEachPage)}] >>`,
        ],
        packed(
          isScan ? '595 0 0 842 0 0 cm /Scan Do' : `BT /F 11 Tf 16 TL 60 780 Td ${lines()} ET`,
        ),
        isScan ? scan() : ['null'],
      ]
    }).flat(),
    ...times(fields, (at) => {
      const [page, row] = [Math.floor(at / onEachPage), at % onEachPage]
      const bottom = 780 - row * 16
      return [
        `<< /Type /Annot /Subtype /Widget /F 4 /P ${4 + page * 3} 0 R /Rect [400 ${bottom} 560 ${bottom + 14}] /FT /Tx /T (field ${at}) /V (value ${at}) >>`,
      ]
    }),
  ]
  const written = [Buffer.from('%PDF-1.7\n')]
  let length = written[0].length
  const starts = objects.map((parts, at) => {
    const start = length
    const isStream = parts.length > 1
    const object = Buffer.concat(
      [`${at + 1} 0 obj\n`, ...parts, isStream ? '\nendstream\nendobj\n' : '\nendobj\n'].map(
        (part) => Buffer.from(part),
      ),
    )
    written.push(object)
    length += object.length
    return start
  })
  const rows = starts.map((start) => `${String(start).padStart(10, '0')} 00000 n \n`).join('')
  const size = objects.length + 1
  written.push(
    Buffer.from(
      `xref\n0 ${size}\n0000000000 65535 f \n${rows}trailer\n<< /Size ${size} /Root 1 0 R >>\nstartxref\n${length}\n%%EOF\n`,
    ),
  )
  return Buffer.concat(written)
}

const firstLineOf = ({ seed }) => ({
  op: 'putTextEdit',
  input: {
    pageIndex: 0,
    rect: [60, 777, 535, 790],
    oldText: lineBy(randomFrom(seed)),
    newText: 'The price of the 계약 is new.',
    fontSize: 11,
  },
})
const newTextOf = ({ pages }) => ({
  op: 'addTextInsert',
  input: {
    pageIndex: pages >> 1,
    origin: [60, 30],
    text: '새 문장이다.',
    fontSize: 11,
    color: [0, 0, 0],
  },
})
const noteOf = ({ pages }) => ({
  op: 'addDrawing',
  drawing: {
    kind: 'note',
    pageIndex: pages >> 1,
    at: [60, 800],
    contents: '확인했다.',
    color: [1, 0.8, 0],
  },
})

const stampsOnAllPages = {
  op: 'setStamps',
  cfg: { wm: { text: '사본' }, hf: { headerLeft: '계약서', pageNumber: true } },
}
const formOf = (fields) => ({ pages: fields / 40, seed: 7, fields })
const valueOf = (at) => ({
  op: 'setFormValue',
  value: { name: `field ${at}`, kind: 'text', value: `값 ${at}` },
})

const pdfs = [
  { name: 'PDF, 10 pages of text', given: { pages: 10, seed: 7 } },
  { name: 'PDF, 100 pages of text', given: { pages: 100, seed: 7 } },
  { name: 'PDF, 1,000 pages of text', given: { pages: 1_000, seed: 7 } },
  { name: 'PDF, 20 scanned pages', given: { pages: 20, seed: 7, isScan: true } },
]

export const MEASURED = [
  ...workbooks.flatMap(({ name, given }) => [
    { name: `${name}: one cell`, make: () => workbook(given), edits: one(cellOf(given.rows)) },
    { name: `${name}: a new row`, make: () => workbook(given), edits: () => rowOf(given.rows) },
    {
      name: `${name}: appended to itself`,
      make: () => workbook(given),
      edits: append(() => workbook({ ...given, seed: 8 })),
    },
    { name: `${name}: PDF`, make: () => workbook(given), as: 'pdf' },
    {
      name: `${name}: picture of a page`,
      make: () => workbook(given),
      as: { pictures: [{ sheet: 'Data', range: 'A2' }] },
    },
  ]),
  ...documents.flatMap(({ name, given }) => [
    {
      name: `${name}: one paragraph`,
      make: () => document(given),
      edits: one(paragraphOf(given.paragraphs)),
    },
    {
      name: `${name}: appended to itself`,
      make: () => document(given),
      edits: append(() => document({ ...given, seed: 8 })),
    },
    { name: `${name}: PDF`, make: () => document(given), as: 'pdf' },
    {
      name: `${name}: picture of a page`,
      make: () => document(given),
      as: { pictures: [{ block: given.paragraphs >> 1 }] },
    },
  ]),
  ...decks.flatMap(({ name, given }) => [
    { name: `${name}: one title`, make: () => deck(given), edits: one(titleOf(given.slides)) },
    {
      name: `${name}: appended to itself`,
      make: () => deck(given),
      edits: append(() => deck({ ...given, seed: 8 })),
    },
    { name: `${name}: PDF`, make: () => deck(given), as: 'pdf' },
    {
      name: `${name}: picture of a slide`,
      make: () => deck(given),
      as: { pictures: [{ slide: given.slides >> 1 }] },
    },
  ]),
  ...pdfs.flatMap(({ name, given }) => [
    { name: `${name}: read`, make: () => pdf(given) },
    ...(given.isScan
      ? []
      : [{ name: `${name}: one line`, make: () => pdf(given), edits: one(firstLineOf(given)) }]),
    { name: `${name}: new text`, make: () => pdf(given), edits: one(newTextOf(given)) },
    { name: `${name}: one comment`, make: () => pdf(given), edits: one(noteOf(given)) },
    {
      name: `${name}: one page less`,
      make: () => pdf(given),
      edits: one({ op: 'deletePage', pageIndex: given.pages >> 1 }),
    },
    {
      name: `${name}: another one of this size`,
      make: () => pdf(given),
      edits: () => [{ op: 'append_document', bytes: pdf({ ...given, seed: given.seed + 1 }) }],
    },
    {
      name: `${name}: watermark, header and page numbers`,
      make: () => pdf(given),
      edits: one(stampsOnAllPages),
    },
    {
      name: `${name}: pictures of all pages`,
      make: () => pdf(given),
      as: { pictures: 'all' },
      isPdf: true,
    },
    {
      name: `${name}: picture of a page`,
      make: () => pdf(given),
      as: { pictures: [{ page: given.pages >> 1 }] },
      isPdf: true,
    },
  ]),
  ...[40, 1_000].flatMap((fields) => [
    {
      name: `PDF, a form of ${count(fields)} fields: one value`,
      make: () => pdf(formOf(fields)),
      edits: one(valueOf(0)),
    },
    {
      name: `PDF, a form of ${count(fields)} fields: all values`,
      make: () => pdf(formOf(fields)),
      edits: () => times(fields, valueOf),
    },
  ]),
]
