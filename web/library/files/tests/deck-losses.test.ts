import { describe, expect, test } from 'vitest'
import type { Edit } from '../contract'
import {
  bulletXml,
  cellXml,
  FIRST_SLIDE,
  groupXml,
  paragraphXml,
  pictureXml,
  shapeXml,
  tableXml,
  withObjects,
  withPart,
  withWorkbook,
  words,
} from './decks'
import { LISTS, PIXEL } from './every-edit'
import { bytesOf, sample, xmlOf } from './library'
import { deckIn, openSession } from './session'

const { edit, read } = openSession()
const deck = sample('plan.pptx')
const title = { slide: 0, el: 'e_2' }
const setTitle: Edit = { op: 'setText', target: title, paragraphs: words('here') }
const slidesOf = async (file: Uint8Array) => deckIn(await read(file)).slides

describe('what an edit takes away without being there to delete it is a failure', () => {
  const picture = { op: 'setImageFill', target: title, source: { bytes: PIXEL } }
  test('a picture under a plain fill', async () => {
    const source = bytesOf(await edit(deck, [picture]))
    const target = (await slidesOf(source))[0]!.elements[0]!.place
    const fill = (value: string) => edit(source, [{ op: 'setFill', target, fill: value }])
    expect(await fill('#336699')).toMatchObject({
      status: 'failed',
      step: 'check',
      reason: expect.stringContaining('lost a picture'),
      places: [target],
    })
    expect(await fill('none')).toMatchObject({ status: 'done' })
  })

  test('a picture in a cell or behind a slide that gets a colour', async () => {
    const source = withObjects(deck, tableXml(9, cellXml('a', true)))
    const paint = {
      op: 'setTableStyle',
      target: { slide: 0, el: 'e_9' },
      shadingColor: '#336699',
      cells: [{ row: 0, col: 0 }],
    }
    expect(await edit(source, [paint])).toMatchObject({
      status: 'failed',
      step: 'check',
      reason: expect.stringContaining('lost a picture'),
      places: [{ slide: 0, el: 'e_9' }],
    })
  })

  test('the slide that a link leads to', async () => {
    const link = { op: 'setLink', target: title, link: { kind: 'slide', slideIndex: 2 } }
    const remove = { op: 'deleteSlide', target: { slide: 2 } }
    expect(await edit(deck, [link, remove])).toMatchObject({
      status: 'failed',
      edit: 1,
      step: 'check',
      reason: expect.stringContaining('Slide 0 links to slide 2'),
    })
    const reused = { op: 'addBlankSlide', target: { slide: 0 } }
    expect(await edit(deck, [link, remove, reused])).toMatchObject({ status: 'failed', edit: 1 })
    const source = bytesOf(await edit(deck, [link]))
    const unlink = { ...link, link: null }
    expect(await edit(source, [unlink, remove])).toMatchObject({ status: 'done' })
  })
})

describe('an edit that is there to delete takes what it holds', () => {
  const inside = { slide: 0, el: 'e_9' }
  const nested = groupXml(9, shapeXml(10, paragraphXml('a')), groupXml(11, pictureXml(12)))
  const bullets = shapeXml(9, paragraphXml('a', bulletXml))
  const twoRows = tableXml(9, cellXml('a', true), cellXml('b'))
  const group = { op: 'groupElements', target: { slide: 1 }, els: ['e_3', 'e_4'], as: 'group' }
  const inGroup = { slide: 1, el: { created: 'group' } }
  test.each([
    [
      'a group in a group',
      nested,
      [{ op: 'deleteElement', target: { slide: 0, el: 'e_11' }, group: 'e_9' }],
    ],
    ['a group that an edit made', '', [group, { op: 'deleteElement', target: inGroup }]],
    ['a row', twoRows, [{ op: 'tableStructure', target: inside, kind: 'delete-row', index: 0 }]],
    [
      'bullets',
      bullets,
      [{ op: 'setParagraphFormat', target: inside, format: { bullet: 'none' } }],
    ],
  ] as [string, string, Edit[]][])('%s with a picture', async (_, object, edits) => {
    const source = object ? withObjects(deck, object) : deck
    expect(await edit(source, edits)).toMatchObject({ status: 'done' })
  })
})

test('an edit that deletes one picture of several is not there to take the others', async () => {
  const diagram = { slide: 0, el: { created: 'diagram' } }
  const fill = (node: number): Edit => ({
    op: 'setSmartArtPicture',
    target: diagram,
    node: [node],
    bytes: PIXEL,
    ext: 'png',
  })
  const remove = { op: 'setSmartArtPicture', target: diagram, node: [0], remove: true }
  const toText = { op: 'convertSmartArt', target: diagram, to: 'text' }
  const [add] = LISTS.setSmartArtPicture!
  const source = bytesOf(await edit(deck, [add!, fill(0), fill(1)]))
  const target = (await slidesOf(source))[0]!.elements.at(-1)!.place
  expect(await edit(source, [{ ...remove, target }])).toMatchObject({ status: 'done' })
  expect(
    await edit(source, [
      { ...remove, target },
      { ...toText, target },
    ]),
  ).toMatchObject({ status: 'failed', edit: 1, step: 'check' })
})

test('a picture that is merged into another one is lost', async () => {
  const source = withObjects(deck, pictureXml(10), pictureXml(11).replace('914400', '1371600'))
  const merge = { op: 'mergeShapes', target: { slide: 0 }, ids: ['e_10', 'e_11'], mode: 'fragment' }
  expect(await edit(source, [merge])).toMatchObject({
    status: 'failed',
    step: 'check',
    places: [{ slide: 0, el: 'e_11' }],
  })
})

test('a picture in a group is formatted by the place that reading gives', async () => {
  const source = withObjects(deck, groupXml(9, pictureXml(10), shapeXml(11, paragraphXml('a'))))
  const patch = { recolor: { kind: 'sepia' } }
  const format = { op: 'formatPicture', target: { slide: 0, el: 'e_10' }, group: 'e_9', patch }
  expect(xmlOf(bytesOf(await edit(source, [format])), FIRST_SLIDE)).toContain('<a:duotone>')
})

test('an edit that reaches some of its elements only is a failure', async () => {
  const source = withObjects(deck, pictureXml(10), shapeXml(11, paragraphXml('a')))
  const format = (...els: string[]) => ({
    op: 'formatPicture',
    target: { slide: 0 },
    targets: els.map((el) => ({ el })),
    patch: { recolor: { kind: 'sepia' } },
  })
  expect(await edit(source, [format('e_10')])).toMatchObject({ status: 'done' })
  expect(await edit(source, [format('e_10', 'e_11')])).toMatchObject({
    status: 'failed',
    step: 'apply',
    reason: expect.stringContaining('1 of 2'),
  })
})

test('a comment of a copied slide is its own', async () => {
  const comment = { op: 'addComment', target: { slide: 0 }, author: 'Kim', text: 'Good' }
  const source = bytesOf(await edit(deck, [comment]))
  const copy = { op: 'duplicateSlide', target: { slide: 0 }, as: 'copy' }
  const target = { slide: { created: 'copy' } }
  const commentsAfter = async (change: Edit) => {
    const slides = await slidesOf(bytesOf(await edit(source, [copy, change])))
    return slides.slice(0, 2).map(({ comments }) => comments.map(({ text }) => text))
  }
  expect(await commentsAfter({ op: 'deleteComment', target, authorId: 0, idx: 1 })).toEqual([
    ['Good'],
    [],
  ])
  expect(await commentsAfter({ ...comment, target, text: 'New' })).toEqual([
    ['Good'],
    ['Good', 'New'],
  ])
})

test('a line end of Windows in new text is one line break', async () => {
  const edits: Edit[] = [{ ...setTitle, paragraphs: words('one\r\ntwo\rthree') }]
  const xml = xmlOf(bytesOf(await edit(deck, edits)), FIRST_SLIDE)
  expect(xml).toMatch(/one<\/a:t><\/a:r><a:br\/><a:r>.*two<\/a:t><\/a:r><a:br\/><a:r>.*three</)
})

test('a line end that is there stays as it is when the text gets another look', async () => {
  const text = '<a:t>one&#10;two &quot;x&quot;</a:t>'
  const source = withPart(deck, FIRST_SLIDE, (xml) => xml.replace(/<a:t>[^<]*<\/a:t>/, text))
  const font = { op: 'setFont', target: title, font: { bold: true } }
  const xml = xmlOf(bytesOf(await edit(source, [font])), FIRST_SLIDE)
  expect(xml).toMatch(/<a:rPr\b[^>]*\sb="1"[^>]*>(?:(?!<\/a:r>)[\s\S])*<a:t>one\ntwo "x"<\/a:t>/)
})

test('new text keeps the shadow of the old one, or gets the one that an edit gives it', async () => {
  const shadow = (blurRad: number, color: string) =>
    `<a:effectLst><a:outerShdw blurRad="${blurRad}"><a:srgbClr val="${color}"/></a:outerShdw></a:effectLst>`
  const old = shadow(38100, '112233')
  const source = withPart(deck, FIRST_SLIDE, (xml) =>
    xml.replace('<a:r>', `<a:r><a:rPr>${old}</a:rPr>`),
  )
  const setText = { ...setTitle, paragraphs: [{ runs: [{ text: 'two' }, { text: ' runs' }] }] }
  const first = xmlOf(bytesOf(await edit(source, [setText])), FIRST_SLIDE)
  expect(first.split(old)).toHaveLength(3)
  const font = { shadow: { color: '#445566', blurRad: 12700, dist: 0, dirDeg: 0 } }
  const setFont = { op: 'setFont', target: title, font }
  const second = xmlOf(bytesOf(await edit(source, [setFont, setText])), FIRST_SLIDE)
  expect(second).not.toContain('112233')
  expect(second.split('<a:srgbClr val="445566"/></a:outerShdw>')).toHaveLength(3)
})

test.each([
  ['no properties', ''],
  ['properties', '<a:rPr lang="en-US"/>'],
])('text gets the shadow that an empty line with %s has', async (_, properties) => {
  const shadow =
    '<a:effectLst><a:outerShdw blurRad="38100"><a:srgbClr val="112233"/></a:outerShdw></a:effectLst>'
  const line =
    `<a:p><a:r>${properties}<a:t></a:t></a:r>` +
    `<a:endParaRPr lang="en-US">${shadow}</a:endParaRPr></a:p>`
  const source = withObjects(deck, shapeXml(9, line))
  const setText = { ...setTitle, target: { slide: 0, el: 'e_9' } }
  const slide = xmlOf(bytesOf(await edit(source, [setText])), FIRST_SLIDE)
  expect(slide).toMatch(new RegExp(`<a:rPr[^>]*>${shadow}</a:rPr><a:t>here<`))
})

const FILLS = [
  '<a:gradFill rotWithShape="1"><a:gsLst><a:gs pos="0"><a:srgbClr val="FF0000"/></a:gs>' +
    '<a:gs pos="100000"><a:schemeClr val="accent1"><a:lumMod val="75000"/></a:schemeClr></a:gs></a:gsLst><a:lin ang="5400000" scaled="0"/></a:gradFill>',
  '<a:pattFill prst="pct50"><a:fgClr><a:srgbClr val="FF0000"/></a:fgClr><a:bgClr><a:srgbClr val="0000FF"/></a:bgClr></a:pattFill>',
  '<a:noFill/>',
]
const twoRuns = (more = {}): Edit => ({
  ...setTitle,
  paragraphs: [{ runs: [{ text: 'two', ...more }, { text: ' runs' }] }],
})

describe.each(FILLS)('new text over text filled with %s', (fill) => {
  const source = withPart(deck, FIRST_SLIDE, (xml) =>
    xml.replace('<a:r>', `<a:r><a:rPr>${fill}</a:rPr>`),
  )
  const savedAfter = async (...edits: Edit[]) =>
    xmlOf(bytesOf(await edit(source, edits)), FIRST_SLIDE)

  test('keeps that', async () => {
    expect((await savedAfter(twoRuns())).split(fill)).toHaveLength(3)
  })

  test('has a color instead where an edit gives one', async () => {
    const one = await savedAfter(twoRuns({ color: '#112233' }))
    expect(one.split(fill)).toHaveLength(2)
    expect(one).toMatch(
      /<a:rPr[^>]*><a:solidFill><a:srgbClr val="112233"\/><\/a:solidFill><\/a:rPr><a:t>two</,
    )
    const font = { op: 'setFont', target: title, font: { color: '#445566' } }
    expect(await savedAfter(twoRuns(), font)).not.toContain(fill)
  })
})

test('text gets the gradient that an empty line has', async () => {
  const line = `<a:p><a:r><a:t></a:t></a:r><a:endParaRPr lang="en-US">${FILLS[0]}</a:endParaRPr></a:p>`
  const source = withObjects(deck, shapeXml(9, line))
  const setText = { ...setTitle, target: { slide: 0, el: 'e_9' } }
  const slide = xmlOf(bytesOf(await edit(source, [setText])), FIRST_SLIDE)
  expect(slide.split(FILLS[0]!)).toHaveLength(3)
})

test('new text keeps the effects that the file has in the older way', async () => {
  const effects =
    '<a:effectDag><a:cont type="tree"><a:blur rad="12700" grow="1"/></a:cont></a:effectDag>'
  const source = withPart(deck, FIRST_SLIDE, (xml) =>
    xml.replace('<a:r>', `<a:r><a:rPr>${effects}</a:rPr>`),
  )
  const slide = xmlOf(bytesOf(await edit(source, [twoRuns()])), FIRST_SLIDE)
  expect(slide.split(effects)).toHaveLength(3)
})

test('an equation takes the place of text with effects', async () => {
  const source = withPart(deck, FIRST_SLIDE, (xml) =>
    xml.replace('<a:r>', '<a:r><a:rPr><a:effectLst/></a:rPr>'),
  )
  const setText = { ...setTitle, paragraphs: words('', { equation: 'x^2' }) }
  expect(await edit(source, [setText])).toMatchObject({ status: 'done' })
})

test('text in a table gets a shadow', async () => {
  const source = withObjects(deck, tableXml(9, cellXml('a')))
  const font = { shadow: { color: '#445566', blurRad: 12700, dist: 0, dirDeg: 0 } }
  const setFont = { op: 'setFont', target: { slide: 0, el: 'e_9' }, font }
  const slide = xmlOf(bytesOf(await edit(source, [setFont])), FIRST_SLIDE)
  expect(slide).toMatch(/<a:tc>.*<a:outerShdw [^>]*><a:srgbClr val="445566"\/>.*<a:t>a</s)
})

test('borders without a color have that of the text', async () => {
  const source = withObjects(deck, tableXml(9, cellXml('a')))
  const borders = { op: 'setTableStyle', target: { slide: 0, el: 'e_9' }, borderPreset: 'all' }
  const lineWith = async (more: object) => {
    const file = bytesOf(await edit(source, [{ ...borders, ...more }]))
    return /<a:lnL\b[\s\S]*?<\/a:lnL>/.exec(xmlOf(file, FIRST_SLIDE))?.[0]
  }
  expect(await lineWith({})).toContain('<a:schemeClr val="tx1"/>')
  expect(await lineWith({ borderColor: '#336699' })).toContain('<a:srgbClr val="336699"/>')
})

test('text gets the new font, also when an edit follows on its slide', async () => {
  const edits = LISTS.replaceFont!
  const after = {
    op: 'reorderElement',
    target: { slide: 0, el: { created: 'shape' } },
    dir: 'back',
  }
  const xml = xmlOf(bytesOf(await edit(deck, [...edits, after])), FIRST_SLIDE)
  expect(xml).toContain('typeface="Georgia"')
  expect(xml).not.toContain('Impact')
})

describe('what GenOffice would pass over is a failure', () => {
  test.each([
    ['a colour by its name', { ...setTitle, paragraphs: words('x', { color: 'red' }) }],
    ['a size with a unit', { op: 'setFont', target: title, font: { fontSizePt: '24pt' } }],
    ['a field that is not known', { ...setTitle, colour: '#FF0000' }],
    ['a field of a run', { ...setTitle, paragraphs: words('x', { size: 24 }) }],
    [
      'a choice that a transition does not have',
      { op: 'setTransition', target: { slide: 0 }, kind: 'fade', variant: 'left' },
    ],
    ['no text', { ...setTitle, paragraphs: [] }],
    ['one of two values', { ...setTitle, paragraphs: words('x', { underlineStyle: 'dbl' }) }],
    [
      'more values than categories',
      {
        op: 'setChart',
        target: { slide: 2, el: 'e_3' },
        patch: { categories: ['A'], series: [{ name: 'S', values: [1, 2] }] },
      },
    ],
    [
      'a kind that charts do not have',
      { op: 'setChart', target: { slide: 2, el: 'e_3' }, patch: { kind: 'donut' } },
    ],
    ['one of two ways to order', { op: 'reorderElement', target: title, dir: 'back', to: 1 }],
    ['null for a place', { op: 'moveSlide', target: { slide: 0 }, to: null }],
    ['what is so already', { op: 'setHidden', target: { slide: 0 }, hidden: false }],
  ] as [string, Edit][])('%s', async (_, each) => {
    expect(await edit(deck, [each])).toMatchObject({ status: 'failed', edit: 0, step: 'apply' })
  })

  test('a link to a slide that is not there', async () => {
    const link = { kind: 'slide', slideIndex: 9 }
    const edits = [{ ...setTitle, paragraphs: words('x', { link }) }]
    expect(await edit(deck, edits)).toMatchObject({ status: 'failed', edit: 0, step: 'address' })
  })

  test('text in the version of an element that PowerPoint does not show', async () => {
    const twice = (xml: string) =>
      xml.replace(
        /<p:sp>[\s\S]*?<\/p:sp>/,
        (shape) =>
          '<mc:AlternateContent xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006">' +
          '<mc:Choice xmlns:p14="http://schemas.microsoft.com/office/powerpoint/2010/main" Requires="p14">' +
          `${shape}</mc:Choice><mc:Fallback>${shape}</mc:Fallback></mc:AlternateContent>`,
      )
    const source = withPart(deck, 'ppt/slides/slide1.xml', twice)
    expect(await edit(source, [setTitle])).toMatchObject({
      status: 'failed',
      step: 'apply',
      reason: expect.stringContaining('older programs'),
    })
  })

  const trend =
    '<c:trendline><c:trendlineType val="linear"/><c:dispRSqr val="0"/><c:dispEq val="0"/></c:trendline>'
  const inChart = (change: (xml: string) => string) =>
    withPart(deck, 'ppt/charts/chart1.xml', change)
  const linked = withPart(deck, 'ppt/charts/_rels/chart1.xml.rels', (xml) =>
    xml.replace(/Target="[^"]*xlsx"/, 'Target="file:///data.xlsx" TargetMode="External"'),
  )
  test.each([
    ['a trend line', inChart((xml) => xml.replace('<c:cat>', `${trend}<c:cat>`))],
    ['ofPieChart', inChart((xml) => xml.replaceAll('c:barChart>', 'c:ofPieChart>'))],
    ['a workbook outside this file', linked],
    ['more than one sheet', withWorkbook(deck, 'a second sheet')],
    ['formulas', withWorkbook(deck, 'a formula')],
  ])('%s of a chart, which GenOffice does not write again', async (what, source) => {
    const chart = { op: 'setChart', target: { slide: 2, el: 'e_3' }, patch: { title: 'x' } }
    expect(await edit(source, [chart])).toMatchObject({
      status: 'failed',
      step: 'apply',
      reason: expect.stringContaining(what),
    })
    expect(await edit(source, [setTitle])).toMatchObject({ status: 'done' })
  })
})

test('a deck keeps the fonts that were replaced before other edits', async () => {
  const source = bytesOf(
    await edit(deck, [{ op: 'setFont', target: title, font: { fontFamily: 'Arial' } }]),
  )
  const replace = { op: 'replaceFont', from: 'Arial', to: 'Georgia' }
  const move = { op: 'reorderElement', target: title, dir: 'front' }
  const slide = xmlOf(bytesOf(await edit(source, [replace, move])), FIRST_SLIDE)
  expect(slide).toContain('Georgia')
  expect(slide).not.toContain('Arial')
})

describe('what the file writes in another way is as the edit asked', () => {
  const broken = paragraphXml('one').replace('</a:p>', '<a:br/>') + paragraphXml('two').slice(5)
  const source = withObjects(
    deck,
    shapeXml(9, broken),
    tableXml(10, cellXml('a')),
    shapeXml(11, paragraphXml('한글').replace('en-US', 'ko-KR')),
  )
  const target = { slide: 0, el: 'e_9' }
  test.each([
    ['a line break in a paragraph', { op: 'setFont', target, font: { bold: true } }],
    ['a line break in new text', { op: 'setText', target, paragraphs: words('a\r\nb') }],
    [
      'a line break in a cell',
      {
        op: 'setTableCell',
        target: { slide: 0, el: 'e_10' },
        row: 0,
        col: 0,
        paragraphs: words('a\nb'),
      },
    ],
    ['a colour in small letters', { op: 'setFill', target, fill: '#a0b0c0' }],
    ['a colour that is said to be solid', { op: 'setFill', target, fill: '#A0B0C0FF' }],
    ['a size with many digits', { op: 'setFont', target, font: { fontSizePt: 10.667 } }],
    [
      'Latin text over Korean',
      { op: 'setText', target: { slide: 0, el: 'e_11' }, paragraphs: words('Plan') },
    ],
  ] as [string, Edit][])('%s', async (_, each) => {
    expect(bytesOf(await edit(source, [each]))).toBeDefined()
  })
})
