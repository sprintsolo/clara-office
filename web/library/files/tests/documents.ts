import { parseDocx } from '@genoffice/docx-engine'
import { expect } from 'vitest'
import type { DocumentContent, Edit, EditAnswer } from '../contract'
import { withPart } from './decks'
import { PIXEL } from './every-edit'
import { changedParts, inRepo, sample, xmlOf } from './library'

export const report = sample('report.docx')
export const reviewed = sample('reviewed.docx')
export const blank = inRepo('apps/shell/build/shell-new/blank.docx')

export const at = (...blockIndexes: (number | { created: string })[]) => ({ blockIndexes })
export const on = (op: string, ...blocks: (number | { created: string })[]) => ({
  op,
  target: at(...blocks),
})
const chart: Edit = {
  op: 'insert_chart',
  kind: 'bar',
  title: 'Before',
  categories: ['A', 'B'],
  series: [{ name: 'S', values: [1, 2] }],
  afterBlockIndex: 4,
  as: 'chart',
}
export const inControl = withPart(report, 'word/document.xml', (xml) =>
  xml.replace(
    /<w:p>(?:(?!<\/w:p>).)*35,344건의.*?<\/w:p>/s,
    (paragraph) =>
      `<w:sdt><w:sdtPr><w:tag w:val="part"/><w:id w:val="7"/></w:sdtPr><w:sdtContent>${paragraph}</w:sdtContent></w:sdt>`,
  ),
)
export const sheet = (more = '') =>
  `<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="851" w:footer="992" w:gutter="0"/>${more}</w:sectPr>`
export const run = (text: string, look = '') =>
  `<w:r>${look && `<w:rPr>${look}</w:rPr>`}<w:t xml:space="preserve">${text}</w:t></w:r>`
export const paragraph = (content: string, more = '') =>
  `<w:p>${more && `<w:pPr>${more}</w:pPr>`}${content}</w:p>`
export const table = (...rows: string[][]) =>
  `<w:tbl><w:tblPr/><w:tblGrid>${rows[0]!.map(() => '<w:gridCol w:w="3000"/>').join('')}</w:tblGrid>${rows
    .map(
      (cells) =>
        `<w:tr>${cells.map((cell) => `<w:tc><w:tcPr><w:tcW w:w="3000" w:type="dxa"/></w:tcPr>${cell}</w:tc>`).join('')}</w:tr>`,
    )
    .join('')}</w:tbl>`
export const field = (code: string, result: string, begin = '') =>
  `<w:r><w:fldChar w:fldCharType="begin">${begin}</w:fldChar></w:r><w:r><w:instrText xml:space="preserve"> ${code} </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r>${run(result)}<w:r><w:fldChar w:fldCharType="end"/></w:r>`
export const control = (tag: string, content: string) =>
  `<w:sdt><w:sdtPr><w:tag w:val="${tag}"/><w:id w:val="${tag.length + 700}"/></w:sdtPr><w:sdtContent>${content}</w:sdtContent></w:sdt>`
export const documentOf = (...blocks: string[]) =>
  withPart(report, 'word/document.xml', (xml) =>
    xml.replace(
      /<w:body>[\s\S]*<\/w:body>/,
      `<w:body>${blocks.join('')}${blocks.at(-1)!.startsWith('<w:sectPr>') ? '' : sheet()}</w:body>`,
    ),
  )
const PICTURE_RUN = /<w:r>(?:(?!<w:r>)[\s\S])*?<a:blip[\s\S]*?<\/w:r>/
export const pictureOf = (width: number) =>
  PICTURE_RUN.exec(xmlOf(report, 'word/document.xml'))![0].replace(
    /cx="\d+"/g,
    `cx="${width * 9525}"`,
  )

const wrap: Edit = { op: 'wrap_content_control', startBlockIndex: 3, endBlockIndex: 4, tag: 'part' }
const style: Edit = { op: 'define_style', styleId: 'Mine', name: 'Mine', run: { bold: true } }

type Example = { source: Uint8Array; edits: Edit[] }
const inReport = (...edits: Edit[]): Example => ({ source: report, edits })
const inReviewed = (...edits: Edit[]): Example => ({ source: reviewed, edits })

export const EXAMPLES: Record<string, Example> = {
  setFont: inReport({ ...on('setFont', 3), bold: true, color: '#AA0000', fontSize: 15 }),
  setMatchedFont: inReport({ op: 'setMatchedFont', text: '남부센터', highlight: 'yellow' }),
  setParagraphFormat: inReport({
    ...on('setParagraphFormat', 3, 4),
    align: 'center',
    lineSpacing: 1.5,
    indentLeft: 300,
  }),
  setHeadingLevel: inReport({ ...on('setHeadingLevel', 3), level: 2 }),
  applyStyle: inReport({ ...on('applyStyle', 3), styleId: 'Caption' }),
  findReplace: inReport({ op: 'findReplace', find: '남부센터', replace: 'South <&>' }),
  deleteBlocks: inReport(on('deleteBlocks', 3, 13)),
  moveBlocks: inReport({ op: 'moveBlocks', blockIndexes: [13, 14], afterBlockIndex: -1 }),
  setList: inReport({ ...on('setList', 3, 4), kind: 'number' }),
  clearList: inReport({ ...on('setList', 3, 4), kind: 'bullet' }, on('clearList', 4)),
  setImageProperties: inReport({
    ...on('setImageProperties', 13),
    widthPx: 200,
    heightPx: 100,
    altText: 'Bars',
  }),
  insertToc: inReport({ op: 'insertToc', afterBlockIndex: 1 }),
  insertField: inReport({ ...on('insertField', 3), type: 'DATE', args: '\\@ "yyyy"' }),
  insertBookmark: inReport({ ...on('insertBookmark', 3), name: 'here' }),
  updateFields: inReport(
    { ...on('insertField', 9), type: 'SEQ', args: 'Figure' },
    { ...on('insertField', 3), type: 'SEQ', args: 'Figure' },
    { op: 'updateFields', scope: 'SEQ' },
  ),
  insertTableRow: inReport({ ...on('insertTableRow', 19), row: 1 }),
  deleteTableRow: inReport({ ...on('deleteTableRow', 19), row: 1 }),
  insertTableColumn: inReport({ ...on('insertTableColumn', 19), col: 1 }),
  deleteTableColumn: inReport({ ...on('deleteTableColumn', 19), col: 1 }),
  mergeTableCells: inReport({
    ...on('mergeTableCells', 19),
    range: { row: 1, col: 0, rowEnd: 2, colEnd: 1 },
  }),
  splitTableCell: inReport(
    { ...on('mergeTableCells', 19), range: { row: 1, col: 0, rowEnd: 2 } },
    { ...on('splitTableCell', 19), cell: { row: 1, col: 0 } },
  ),
  setTableCellFormat: inReport({
    ...on('setTableCellFormat', 19),
    range: { row: 1, col: 2 },
    fill: '#FFCC00',
    borders: { all: { style: 'single', width: 1, color: '#FF0000' } },
  }),
  setTableStyle: inReport({ ...on('setTableStyle', 19), look: { firstRow: true } }),
  insert_content: inReport({
    op: 'insert_content',
    afterBlockIndex: 4,
    html: '<h2>Head</h2><p>one <strong>two</strong></p><ul><li>a</li></ul><table><tr><td>x</td><td>y</td></tr></table>',
  }),
  replace_blocks: inReport({
    op: 'replace_blocks',
    startBlockIndex: 3,
    endBlockIndex: 4,
    html: '<p>New <em>text</em></p>',
  }),
  insert_image: inReport({ op: 'insert_image', url: PIXEL, afterBlockIndex: 4 }),
  insert_picture: inReport({
    op: 'insert_picture',
    url: PIXEL,
    width: '2cm',
    float: { x: '1cm', y: '1cm', wrap: 'square' },
    altText: 'A dot',
    afterBlockIndex: 4,
  }),
  insert_text_box: inReport({
    op: 'insert_text_box',
    text: 'Box',
    width: '5cm',
    height: '2cm',
    x: '1cm',
    y: '1cm',
    fill: '#FFFF00',
    afterBlockIndex: 4,
  }),
  insert_chart: inReport(chart),
  edit_chart: inReport(chart, {
    op: 'edit_chart',
    blockIndex: { created: 'chart' },
    title: 'Later',
    series: [{ index: 0, values: [7, 8] }],
  }),
  set_header_footer: inReport({ op: 'set_header_footer', kind: 'header', text: 'Top {PAGE}' }),
  set_page_setup: inReport({ op: 'set_page_setup', orientation: 'landscape' }),
  insert_section_break: inReport(
    { op: 'insert_section_break', afterBlockIndex: 15, type: 'nextPage', as: 'later' },
    { op: 'set_page_setup', section: { created: 'later' }, columns: { count: 2 } },
  ),
  set_watermark: inReport({ op: 'set_watermark', text: 'DRAFT' }),
  define_style: inReport(style, { ...on('applyStyle', 3), styleId: 'Mine' }),
  add_comment: inReport({ op: 'add_comment', blockIndex: 3, text: '35,344', comment: 'Sure?' }),
  reply_comment: inReviewed({ op: 'reply_comment', parentId: '2', text: 'Yes' }),
  resolve_comment: inReviewed({ op: 'resolve_comment', id: '2' }),
  delete_comment: inReviewed({ op: 'delete_comment', id: '0', withReplies: true }),
  accept_changes: inReviewed({ op: 'accept_changes', all: true }),
  reject_changes: inReviewed({ op: 'reject_changes', ids: ['r4', 'r5'] }),
  insert_footnote: inReport({ op: 'insert_footnote', blockIndex: 3, text: 'Counted twice' }),
  insert_endnote: inReport({ op: 'insert_endnote', blockIndex: 3, text: 'At the end' }),
  edit_note: inReport({ op: 'edit_note', id: '1', find: '오배송률', replace: 'Rate' }),
  delete_note: inReport({ op: 'delete_note', kind: 'footnote', id: '1' }),
  set_properties: inReport({
    op: 'set_properties',
    core: { title: 'Changed' },
    custom: { Round: 2 },
  }),
  wrap_content_control: inReport(wrap),
  unwrap_content_control: {
    source: inControl,
    edits: [{ op: 'unwrap_content_control', tag: 'part' }],
  },
  append_document: inReport({ op: 'append_document', bytes: reviewed }),
}

export function mixedEdits({ blocks, sections }: DocumentContent): Edit[] {
  const paragraphs = blocks.flatMap(({ type, text }, index) =>
    type === 'paragraph' && text.trim().length > 3 ? [index] : [],
  )
  const table = blocks.findIndex(
    ({ table }) => table && !table.merged && table.rows > 1 && table.cols > 1,
  )
  const [first, second] = paragraphs
  const last = blocks.length - 1
  const canMove = last > 0 && !sections.slice(0, -1).some(({ lastBlock }) => lastBlock === last)
  return [
    { op: 'insert_content', afterBlockIndex: -1, html: '<p>Before all</p>', as: 'new' },
    ...(canMove ? [{ op: 'moveBlocks', blockIndexes: [last], afterBlockIndex: -1 }] : []),
    { ...on('setFont', { created: 'new' }), bold: true },
    ...(first === undefined ? [] : [{ ...on('setFont', first), italic: true }]),
    ...(second === undefined
      ? []
      : [{ op: 'add_comment', blockIndex: second, comment: 'Seen', author: 'Ann' }]),
    ...(table < 0
      ? []
      : [
          { ...on('insertTableRow', table), row: 0 },
          { ...on('deleteTableRow', table), row: 1 },
        ]),
  ]
}

const WRITTEN_BESIDE =
  /\.rels$|^\[Content_Types\]\.xml$|^docProps\/core\.xml$|^word\/(?:document|styles|numbering|settings|comments\w*|people|footnotes|endnotes)\.xml$|^word\/(?:media|charts|embeddings)\//

export async function expectTheRestAsItWas(source: Uint8Array, answer: EditAnswer): Promise<void> {
  if (answer.status !== 'done') throw new Error(JSON.stringify(answer))
  const [first, now] = await Promise.all(
    [source, answer.bytes].map(async (file) =>
      (await parseDocx(file)).blocks.flatMap(({ hidden, originalXml }) =>
        hidden ? [] : [originalXml],
      ),
    ),
  )
  const [changed, named] = [new Set<number>(), new Set<string>()]
  const sections = answer.changes.some(({ after }) => after && 'section' in after)
  for (const { before, after } of answer.changes) {
    if (before && 'block' in before) changed.add(before.block)
    if (!before && after && 'block' in after && ('row' in after || 'col' in after))
      changed.add(after.block)
    for (const place of [before, after]) if (place && 'part' in place) named.add(place.part)
  }
  const isLeft = (_: unknown, block: number) => !changed.has(block)
  if (!sections) expect(now).toEqual(expect.arrayContaining(first!.filter(isLeft)))
  const others = changedParts(source, answer.bytes).filter((part) => !WRITTEN_BESIDE.test(part))
  expect(others.filter((part) => !named.has(part))).toEqual([])
}
