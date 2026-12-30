import { getSections, getSlideComments, openPptx, savePptx } from '@genoffice/pptx-engine'
import { runTxn } from '@genoffice/pptx-ops'
import { expect, test } from 'vitest'
import { withPart } from './decks'
import { sample, xmlOf } from './library'

type Op = { op: string; [field: string]: unknown }
const plan = sample('plan.pptx')

const COLORS = {
  dk1: '#000000',
  lt1: '#FFFFFF',
  dk2: '#1F2937',
  lt2: '#F3F4F6',
  accent1: '#4C72B0',
  accent2: '#DD8452',
  accent3: '#55A868',
  accent4: '#C44E52',
  accent5: '#8172B3',
  accent6: '#937860',
  hlink: '#0563C1',
  folHlink: '#954F72',
}

async function edited(deck: Uint8Array, ...ops: Op[]): Promise<Uint8Array> {
  const opened = await openPptx(deck)
  expect(runTxn(opened, { ops }).failures ?? []).toEqual([])
  return savePptx(opened)
}

test('an author with more than attributes keeps the name and the numbers of the comments', async () => {
  const authors = 'ppt/commentAuthors.xml'
  const comment = (text: string) => ({
    op: 'addComment',
    target: { slide: 0 },
    author: 'A. Kim',
    text,
  })
  const first = await edited(plan, comment('first'))
  const more = '<p:extLst><p:ext uri="{19B8F6BF-5375-455C-9EA6-DF929625EA0E}"/></p:extLst>'
  const deck = withPart(first, authors, (xml) =>
    xml.replace(/(<p:cmAuthor\b[^>]*)\/>/, `$1>${more}</p:cmAuthor>`),
  )
  const second = await edited(deck, comment('second'))
  const { archive, deck: read } = await openPptx(second)
  expect(getSlideComments(archive, read.slides[0]!.path)).toMatchObject([
    { author: 'A. Kim', authorId: 0, idx: 1, text: 'first' },
    { author: 'A. Kim', authorId: 0, idx: 2, text: 'second' },
  ])
  expect(xmlOf(second, authors)).toBe(xmlOf(deck, authors).replace('lastIdx="1"', 'lastIdx="2"'))
})

test.each([
  { op: 'setThemeColors', name: 'Others', colors: COLORS },
  { op: 'applyTheme', name: 'Others', colors: COLORS },
  { op: 'replaceFont', from: 'Calibri', to: 'Arial' },
])('$op keeps the text that was typed after a recovery copy', async (change) => {
  const opened = await openPptx(plan)
  const type = (text: string) => {
    const paragraphs = [{ runs: [{ text }] }]
    runTxn(opened, { ops: [{ op: 'setText', target: { slide: 0, el: 'e_2' }, paragraphs }] })
  }
  type('before')
  await savePptx(opened)
  type('after')
  expect(runTxn(opened, { ops: [change] }).failures ?? []).toEqual([])
  expect(xmlOf(await savePptx(opened), 'ppt/slides/slide1.xml')).toContain('<a:t>after</a:t>')
})

test('a color of the old theme can be set after the theme colors changed', async () => {
  const theme = (accent1: string) => ({
    op: 'setThemeColors',
    name: 'Others',
    colors: { ...COLORS, accent1 },
  })
  const target = { slide: 0, el: 'e_2' }
  const words = (more: object) => ({
    op: 'setText',
    target,
    paragraphs: [{ runs: [{ text: 'Title', ...more }] }],
  })
  const blue = await edited(plan, theme('#1155CC'), words({ colorScheme: { scheme: 'accent1' } }))
  const deck = await edited(blue, theme('#CC1155'), words({ color: '#1155CC' }))
  const { deck: read } = await openPptx(deck)
  expect(read.slides[0]!.elements[0]).toMatchObject({
    text: { paragraphs: [{ runs: [{ text: 'Title', color: '#1155CC' }] }] },
  })
})

test.each([
  ['as PowerPoint writes it', undefined],
  [
    'with more inside',
    (xml: string) =>
      xml.replace(/(<p14:sldId id="\d+")\/>/g, '$1><p14:extLst></p14:extLst></p14:sldId>'),
  ],
])(
  'a deleted slide leaves its section, %s, and a new one goes into that of the slide before it',
  async (_, change) => {
    const slides = (await openPptx(plan)).deck.slides.length
    const last = slides - 1
    const presentation = 'ppt/presentation.xml'
    const sectioned = await edited(
      plan,
      { op: 'addSection', atSlideIndex: 0, name: 'Start' },
      { op: 'addSection', atSlideIndex: last, name: 'End' },
    )
    const deck = await edited(
      change ? withPart(sectioned, presentation, change) : sectioned,
      { op: 'deleteSlide', target: { slide: last } },
      { op: 'addBlankSlide', target: { slide: 0 } },
    )
    const list = /<p14:sectionLst[\s\S]*<\/p14:sectionLst>/.exec(xmlOf(deck, presentation))
    expect(list![0].match(/<p14:sldId\b/g)).toHaveLength(slides)
    expect(getSections(await openPptx(deck))).toMatchObject([
      { name: 'Start', slideIndices: [...Array(slides).keys()] },
      { slideIndices: [] },
    ])
  },
)

test.each(['duplicateSlide', 'addBlankSlide'])(
  '%s puts the new slide into the section of the slide before it',
  async (op) => {
    const sectioned = await edited(
      plan,
      { op: 'addSection', atSlideIndex: 1, name: 'Middle' },
      { op: 'addSection', atSlideIndex: 2, name: 'End' },
    )
    const deck = await edited(sectioned, { op, target: { slide: 1 } })
    const { length } = (await openPptx(deck)).deck.slides
    const indices = getSections(await openPptx(deck)).map(({ slideIndices }) => slideIndices)
    expect(indices).toEqual([[0], [1, 2], Array.from({ length: length - 3 }, (_, at) => at + 3)])
  },
)

test('a slide after one that no section has stays outside of them', async () => {
  const presentation = 'ppt/presentation.xml'
  const sectioned = await edited(plan, { op: 'addSection', atSlideIndex: 1, name: 'Second' })
  const deck = withPart(sectioned, presentation, (xml) =>
    xml.replace(/<p14:section name="Default Section"[\s\S]*?<\/p14:section>/, ''),
  )
  const listOf = (file: Uint8Array) =>
    /<p14:sectionLst[\s\S]*<\/p14:sectionLst>/.exec(xmlOf(file, presentation))![0]
  const added = await edited(deck, { op: 'addBlankSlide', target: { slide: 0 } })
  expect(listOf(added)).toBe(listOf(deck))
})
