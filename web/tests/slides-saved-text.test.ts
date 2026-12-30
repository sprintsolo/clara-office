import { createBlankPptx, openPptx, savePptx } from '@genoffice/pptx-engine'
import { runTxn } from '@genoffice/pptx-ops'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { expect, test } from 'vitest'

const offset = { x: 0, y: 0, cx: 3_000_000, cy: 400_000 }
const slideOf = (deck: Uint8Array) => strFromU8(unzipSync(deck)['ppt/slides/slide1.xml']!)

async function edited(...ops: { op: string; [field: string]: unknown }[]): Promise<Uint8Array> {
  const opened = await openPptx(await createBlankPptx())
  for (const op of ops) {
    const el = opened.deck.slides[0]!.elements.at(-1)?.id
    const { failures } = runTxn(opened, { ops: [{ target: { slide: 0, el }, ...op }] })
    expect(failures ?? []).toEqual([])
  }
  return savePptx(opened)
}

test('a link in the text of a table cell is in the saved file', async () => {
  const link = { kind: 'url', url: 'https://example.com/' }
  const deck = await edited(
    { op: 'addTable', target: { slide: 0 }, rows: 1, cols: 1, offset },
    { op: 'setTableCell', row: 0, col: 0, paragraphs: [{ runs: [{ text: 'site', link }] }] },
  )
  const [, id] = /<a:hlinkClick\b[^>]*r:id="([^"]+)"/.exec(slideOf(deck)) ?? []
  expect(strFromU8(unzipSync(deck)['ppt/slides/_rels/slide1.xml.rels']!)).toMatch(
    new RegExp(`Id="${id}"[^>]*https://example\\.com/`),
  )
})

test('plain text that an edit turns into a slide number is a slide number in the saved file', async () => {
  const text = (run: object) => [{ runs: [{ text: '1', ...run }] }]
  const deck = await edited(
    { op: 'addElement', target: { slide: 0 }, kind: 'textbox', offset, paragraphs: text({}) },
    { op: 'setText', paragraphs: text({ field: 'slidenum' }) },
  )
  expect(slideOf(deck)).toMatch(/<a:fld\b[^>]*type="slidenum"/)
})

const shadow =
  '<a:effectLst><a:outerShdw blurRad="38100" dist="38100" dir="2700000" algn="tl">' +
  '<a:schemeClr val="accent1"><a:lumMod val="75000"/><a:alpha val="43000"/></a:schemeClr></a:outerShdw></a:effectLst>'

test('text that is typed over text with a shadow has the shadow in the saved file', async () => {
  const words = (...texts: string[]) => [{ runs: texts.map((text) => ({ text, srcRun: 0 })) }]
  const first = await edited({
    op: 'addElement',
    target: { slide: 0 },
    kind: 'textbox',
    offset,
    paragraphs: words('old'),
  })
  const parts = unzipSync(first)
  const xml = slideOf(first).replace(/(<a:rPr\b[^>]*?)\/>(?=<a:t>old)/, `$1>${shadow}</a:rPr>`)
  expect(xml).toContain(shadow)
  const opened = await openPptx(zipSync({ ...parts, 'ppt/slides/slide1.xml': strToU8(xml) }))
  const el = opened.deck.slides[0]!.elements.at(-1)!.id
  const op = { op: 'setText', target: { slide: 0, el }, paragraphs: words('new', ' words') }
  expect(runTxn(opened, { ops: [op] }).failures ?? []).toEqual([])
  expect(slideOf(await savePptx(opened)).split(shadow)).toHaveLength(3)
})
