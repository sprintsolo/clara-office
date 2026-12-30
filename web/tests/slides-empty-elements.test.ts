import { describe, it, expect } from 'vitest'
import {
  addTable,
  appendRawElements,
  createBlankPptx,
  editTableCellText,
  mergeTableCells,
  editTableStyle,
  openPptx,
  savePptx,
  setTableCellAnchor,
  setTableCellMargins,
  setTableCellVert,
  type TableElement,
} from '@genoffice/pptx-engine'

const EMPTY = /<a:tc><a:txBody>.*?<\/a:tc>/

async function tableWithEmptyCell() {
  const opened = await openPptx(await createBlankPptx())
  const offset = { x: 0, y: 0, cx: 3000000, cy: 400000 }
  const { slide, elementId } = addTable(opened, 0, { rows: 1, cols: 3, offset })!
  const table = slide.elements.find(({ id }) => id === elementId) as TableElement
  table.anchor.originalXml = table.anchor.originalXml.replace(EMPTY, '<a:tc/>')
  slide.structureDirty = true
  return openPptx(await savePptx(opened))
}
const tableOf = (opened: Awaited<ReturnType<typeof openPptx>>) =>
  opened.deck.slides[0]!.elements.find(({ type }) => type === 'table') as TableElement
const cellsOf = (table: TableElement) =>
  table.anchor.originalXml.match(/<a:tc(?:\s[^>]*)?(?:\/>|>[\s\S]*?<\/a:tc>)/g)!

describe('a row with an empty cell written <a:tc/>', () => {
  it.each([
    [0, ['new', '', '']],
    [1, ['', 'new', '']],
    [2, ['', '', 'new']],
  ])('takes text in cell %i', async (col, expected) => {
    const opened = await tableWithEmptyCell()
    const table = tableOf(opened)
    const slide = opened.deck.slides[0]!
    expect(editTableCellText(slide, table.id, 0, col, [{ runs: [{ text: 'new' }] }])).toBe(true)
    const saved = tableOf(await openPptx(await savePptx(opened)))
    const texts = saved.rows[0]!.map(({ text }) =>
      (text?.paragraphs ?? []).map(({ runs }) => runs.map((run) => run.text).join('')).join(),
    )
    expect(texts).toEqual(expected)
  })

  it.each([
    ['anchor', (s, id) => setTableCellAnchor(s, id, 0, 1, 'middle'), 'anchor="ctr"'],
    ['margins', (s, id) => setTableCellMargins(s, id, [{ row: 0, col: 1 }], { l: 7 }), 'marL="7"'],
    ['direction', (s, id) => setTableCellVert(s, id, [{ row: 0, col: 1 }], 'vert'), 'vert="vert"'],
    [
      'fill',
      (s, id) => editTableStyle(s, id, { shadingColor: '#ABCDEF', cells: [{ row: 0, col: 1 }] }),
      'ABCDEF',
    ],
  ] as [string, (slide: Parameters<typeof editTableCellText>[0], id: string) => boolean, string][])(
    'takes the %s in the cell that is meant',
    async (_what, edit, written) => {
      const opened = await tableWithEmptyCell()
      const table = tableOf(opened)
      expect(edit(opened.deck.slides[0]!, table.id)).toBe(true)
      expect(cellsOf(table).map((cell) => cell.includes(written))).toEqual([false, true, false])
    },
  )

  it.each([
    ['is empty', (xml: string) => xml],
    ['has no properties', (xml: string) => xml.replace('<a:tcPr/></a:tc>', '</a:tc>')],
  ])('gets the fill of the whole table when a cell %s', async (_what, change) => {
    const opened = await tableWithEmptyCell()
    const table = tableOf(opened)
    table.anchor.originalXml = change(table.anchor.originalXml)
    editTableStyle(opened.deck.slides[0]!, table.id, { shadingColor: '#ABCDEF' })
    expect(cellsOf(table).map((cell) => cell.includes('ABCDEF'))).toEqual([true, true, true])
  })

  it('merges the cell that is meant', async () => {
    const opened = await tableWithEmptyCell()
    mergeTableCells(opened, 0, tableOf(opened).id, { kind: 'merge-right', row: 0, col: 1 })
    const spans = cellsOf(tableOf(opened)).map((cell) => /gridSpan|hMerge/.exec(cell)?.[0])
    expect(spans).toEqual([undefined, 'gridSpan', 'hMerge'])
  })

  it('stays as it was when nothing in the table is edited', async () => {
    const opened = await tableWithEmptyCell()
    expect(tableOf(await openPptx(await savePptx(opened))).anchor.originalXml).toContain('<a:tc/>')
  })
})

it('opens a group with an empty <p:grpSpPr/>', async () => {
  const opened = await openPptx(await createBlankPptx())
  appendRawElements(opened, 0, [
    '<p:grpSp><p:nvGrpSpPr><p:cNvPr id="9" name="Group"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/></p:grpSp>',
  ])
  const saved = await openPptx(await savePptx(opened))
  expect(saved.deck.slides[0]!.elements.map(({ type }) => type)).toContain('group')
})
