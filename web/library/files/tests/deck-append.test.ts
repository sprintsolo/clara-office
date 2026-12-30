import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { describe, expect, test } from 'vitest'
import {
  getSections,
  getSlideComments,
  getSlideNotes,
  openPptx,
  readCustomShows,
  type OpenedPptx,
  type SlideElement,
} from '@genoffice/pptx-engine'
import { resolveTarget } from '../../../../packages/pptx-engine/src/zip'
import type { Edit } from '../contract'
import { fontWith, paragraphXml, tableXml, words } from './decks'
import { LISTS } from './every-edit'
import { bytesOf, inRepo, sample } from './library'
import { before, linked, typed, withParts } from './parts'
import { deckIn, openSession } from './session'

const { edit, read, capabilities } = openSession()
const plan = sample('plan.pptx')
const wide = sample('korean.pptx')
const PRESENTATION = 'ppt/presentation.xml'

const append = (bytes: Uint8Array | string, as?: string): Edit => ({
  op: 'append_document',
  bytes,
  ...(as && { as }),
})
const made = async (source: Uint8Array, ...edits: Edit[]) => bytesOf(await edit(source, edits))
const merged = (first: Uint8Array, second: Uint8Array) => made(first, append(second))

const textOf = (element: SlideElement) =>
  'text' in element && element.text
    ? element.text.paragraphs.map(({ runs }) => runs.map(({ text }) => text).join('')).join('\n')
    : ''
const titlesOf = ({ deck }: OpenedPptx) => deck.slides.map(({ elements }) => textOf(elements[0]!))
const PLAN = ['사업 계획', '올해 할 일', '분기 목표']

const linksOf = (file: OpenedPptx, part: string) => [...file.archive.readRels(part).values()]
const linkedParts = (file: OpenedPptx, part: string, type: string) =>
  linksOf(file, part)
    .filter((link) => link.type.endsWith(`/${type}`))
    .map((link) => resolveTarget(part, link.target))
const partsIn = (file: OpenedPptx, folder: string) =>
  [...file.archive.entries.keys()].filter((name) => new RegExp(`^ppt/${folder}/[^/]+$`).test(name))
const presentationOf = (file: OpenedPptx) => file.archive.readText(PRESENTATION)!

function lookOf(file: OpenedPptx, slide: number) {
  const { path } = file.deck.slides[slide]!
  const [layout] = linkedParts(file, path, 'slideLayout')
  const [master] = linkedParts(file, layout!, 'slideMaster')
  const [theme] = linkedParts(file, master!, 'theme')
  const nameIn = (part: string, tag: string) =>
    new RegExp(`<${tag}\\b[^>]*?\\sname="([^"]*)"`).exec(file.archive.readText(part)!)?.[1]
  return { master, layout: nameIn(layout!, 'p:cSld'), theme: nameIn(theme!, 'a:clrScheme') }
}

const themed = (source: Uint8Array, name: string) =>
  made(source, { ...LISTS.applyTheme![0]!, name } as Edit)

const box = { x: 914400, y: 914400, cx: 1828800, cy: 914400 }
const textBox = (text: string, more: object = {}): Edit => ({
  op: 'addElement',
  target: { slide: 0 },
  kind: 'textbox',
  offset: box,
  paragraphs: words(text),
  ...more,
})

describe('the look of the slides', () => {
  test('is that of their own layouts, masters and themes', async () => {
    const second = await themed(plan, 'Ours')
    const third = await themed(sample('plan.pptx'), 'Theirs')
    const file = await openPptx(await made(plan, append(second), append(third)))

    expect(titlesOf(file)).toEqual([...PLAN, ...PLAN, ...PLAN])
    const alone = await openPptx(second)
    for (const slide of [0, 1, 2]) {
      const looks = [slide, slide + 3, slide + 6].map((each) => lookOf(file, each))
      expect(looks.map(({ theme }) => theme)).toEqual([
        lookOf(await openPptx(plan), slide).theme,
        'Ours',
        'Theirs',
      ])
      expect(new Set(looks.map(({ layout }) => layout)).size).toBe(1)
      expect(new Set(looks.map(({ master }) => master)).size).toBe(3)
      expect(file.deck.slides[slide + 3]!.background).toEqual(alone.deck.slides[slide]!.background)
    }
  })

  test('comes with a number of its own for every slide, layout and master', async () => {
    const second = await themed(plan, 'Ours')
    const file = await openPptx(await made(plan, append(second), append(second)))
    const numbers = (xml: string, tag: string) =>
      [...xml.matchAll(new RegExp(`<p:${tag}\\b[^>]*?\\sid="(\\d+)"`, 'g'))].map(([, id]) => id!)
    const masters = partsIn(file, 'slideMasters').map((name) => file.archive.readText(name)!)
    const looks = [
      ...numbers(presentationOf(file), 'sldMasterId'),
      ...masters.flatMap((xml) => numbers(xml, 'sldLayoutId')),
    ]
    expect(looks).toHaveLength(24)
    expect(new Set(looks).size).toBe(24)
    expect(looks.every((id) => Number(id) >= 2 ** 31)).toBe(true)
    expect(new Set(numbers(presentationOf(file), 'sldId')).size).toBe(9)
  })

  test('uses the master that is there when it is the same', async () => {
    const file = await openPptx(await merged(plan, await made(plan, textBox('Another'))))
    expect(partsIn(file, 'slideMasters')).toHaveLength(1)
    expect(partsIn(file, 'slideLayouts')).toHaveLength(11)
    expect(new Set([0, 1, 2, 3, 4, 5].map((slide) => lookOf(file, slide).master)).size).toBe(1)
  })

  test('leads to its own slides, when a layout links to one', async () => {
    const deck = withParts(plan, {
      'ppt/slideLayouts/_rels/slideLayout1.xml.rels': linked([
        'rIdCover',
        'slide',
        '../slides/slide1.xml',
      ]),
    })
    const file = await openPptx(await merged(deck, deck))
    const slides = file.deck.slides.map(({ path }) => path)
    expect(new Set(slides).size).toBe(6)
    const covers = [0, 3].map((slide) => {
      const [layout] = linkedParts(file, slides[slide]!, 'slideLayout')
      return linkedParts(file, layout!, 'slide')
    })
    expect(covers).toEqual([[slides[0]], [slides[3]]])
  })
})

describe('text without a format of its own', () => {
  const styled = (xml: string) =>
    xml.replace(
      /(<a:lvl1pPr\b[^>]*?) algn="l"([^>]*><a:defRPr) sz="1800"([^>]*>)<a:solidFill>[\s\S]*?<\/a:solidFill>/,
      '$1 algn="ctr"$2 sz="2800"$3<a:solidFill><a:srgbClr val="CC0000"/></a:solidFill>',
    )
  const second = async (...edits: Edit[]) =>
    withParts(await made(plan, ...edits), { [PRESENTATION]: styled })
  const firstParagraph = (element: SlideElement) => {
    if (!('text' in element) || !element.text) throw new Error('This element has no text.')
    const [{ align, runs } = {} as never] = element.text.paragraphs
    return { align, size: runs[0]!.fontSize, color: runs[0]!.color }
  }

  test('keeps the size, the place and the colour that its own file gives it', async () => {
    const file = await openPptx(await merged(plan, await second(textBox('Plain'))))
    expect(firstParagraph(file.deck.slides[3]!.elements.at(-1)!)).toEqual({
      align: 'center',
      size: 28,
      color: '#CC0000',
    })
  })

  test('keeps the colour of its style, and what it says itself', async () => {
    const source = withParts(await second(textBox('Plain'), textBox('Own')), {
      'ppt/slides/slide1.xml': (xml) =>
        xml
          .replace(
            /(<\/p:spPr>)(<p:txBody>(?:(?!<\/p:txBody>)[\s\S])*Plain)/,
            '$1<p:style><a:lnRef idx="0"><a:schemeClr val="accent1"/></a:lnRef><a:fillRef idx="0">' +
              '<a:schemeClr val="accent1"/></a:fillRef><a:effectRef idx="0"><a:schemeClr val="accent1"/>' +
              '</a:effectRef><a:fontRef idx="minor"><a:srgbClr val="00AA00"/></a:fontRef></p:style>$2',
          )
          .replace(
            /<a:rPr\b[^>]*?(?:\/>|>(?:(?!<\/a:rPr>)[\s\S])*<\/a:rPr>)(?=<a:t>Own)/,
            () => '<a:rPr lang="en-US" sz="1200"/>',
          ),
    })
    const file = await openPptx(await merged(plan, source))
    const [plain, own] = file.deck.slides[3]!.elements.slice(-2)
    expect(firstParagraph(plain!)).toEqual({ align: 'center', size: 28, color: '#00AA00' })
    expect(firstParagraph(own!)).toEqual({ align: 'center', size: 12, color: '#CC0000' })
  })

  test('is kept in the cells of a table', async () => {
    const source = withParts(await second(), {
      'ppt/slides/slide1.xml': before(
        '</p:spTree>',
        tableXml(
          90,
          `<a:tc><a:txBody><a:bodyPr/><a:lstStyle/>${paragraphXml('Cell')}</a:txBody><a:tcPr/></a:tc>`,
        ),
      ),
    })
    const [mine, theirs] = await Promise.all([merged(plan, source), source].map(openEither))
    const cellOf = (file: OpenedPptx, slide: number) => {
      const table = file.deck.slides[slide]!.elements.at(-1)!
      if (table.type !== 'table') throw new Error('This is not a table.')
      return table.rows[0]![0]!.text!.paragraphs[0]!
    }
    expect(cellOf(mine!, 3).align).toBe('center')
    expect(cellOf(mine!, 3).runs[0]!.fontSize).toBe(28)
    expect(cellOf(mine!, 3)).toMatchObject({
      align: cellOf(theirs!, 0).align,
      runs: [{ fontSize: cellOf(theirs!, 0).runs[0]!.fontSize }],
    })
  })

  test('is not written when both files say the same', async () => {
    const source = await made(plan, textBox('Plain'))
    const parts = unzipSync(await merged(plan, source))
    expect(strFromU8(parts['ppt/slides/slide4.xml']!)).toBe(
      strFromU8(unzipSync(source)['ppt/slides/slide1.xml']!),
    )
  })
})
const openEither = async (file: Uint8Array | Promise<Uint8Array>) => openPptx(await file)

describe('slides of another size', () => {
  const placeOf = (element: SlideElement) => element.transform.offset
  test.each([
    ['wide ones on the first', plan, wide, { by: 0.75, right: 0, down: 857250 }],
    ['the first on wide ones', wide, plan, { by: 1, right: 1524000, down: 0 }],
  ])('%s: become smaller or larger evenly, and stand in the middle', async (...given) => {
    const [, first, second, { by, right, down }] = given
    const [alone, file] = await Promise.all([second, merged(first, second)].map(openEither))
    const from = file!.deck.slides.length - alone!.deck.slides.length
    let compared = 0
    for (const [index, { elements }] of alone!.deck.slides.entries())
      for (const [at, element] of elements.entries()) {
        const copy = file!.deck.slides[from + index]!.elements[at]!
        const { x, y, cx, cy } = placeOf(element)
        const now = placeOf(copy)
        const expected = [x * by + right, y * by + down, cx * by, cy * by]
        for (const [key, value] of [now.x, now.y, now.cx, now.cy].entries())
          expect(Math.abs(value - expected[key]!)).toBeLessThanOrEqual(1)
        if (!('text' in element) || !element.text || !('text' in copy)) continue
        const sizes = (each: typeof element) =>
          each.text!.paragraphs.flatMap(({ runs }) => runs.map(({ fontSize }) => fontSize))
        const wanted = sizes(element).map((size) => size! * by)
        for (const [key, size] of sizes(copy as typeof element).entries())
          expect(size).toBeCloseTo(wanted[key]!, 1)
        compared++
      }
    expect(compared).toBeGreaterThan(2)
    expect(file!.deck.size).toEqual((await openPptx(first)).deck.size)
  })

  test('take their charts, diagrams and motion paths along', async () => {
    const path = '<p:animMotion origin="layout" path="M 0 0 L 0.5 0.4 E" pathEditMode="relative">'
    const second = withParts(
      await made(wide, ...LISTS.addChart!, ...LISTS.addSmartArt!, ...LISTS.addAnimation!),
      {
        'ppt/slides/slide1.xml': (xml) =>
          xml.replace(
            /<p:animEffect\b[^>]*>/,
            (effect) =>
              path +
              '<p:cBhvr><p:cTn id="99" dur="500"/><p:tgtEl><p:spTgt spid="2"/></p:tgtEl></p:cBhvr></p:animMotion>' +
              effect,
          ),
        'ppt/charts/chart1.xml': (xml) =>
          xml.replace(
            '</c:chartSpace>',
            '<c:txPr><a:bodyPr/><a:p><a:pPr><a:defRPr sz="2000"/></a:pPr></a:p></c:txPr></c:chartSpace>',
          ),
      },
    )
    const file = await openPptx(await merged(plan, second))
    const { path: slide } = file.deck.slides[3]!
    expect(file.archive.readText(slide)).toContain('path="M 0 0 L 0.5 0.3 E"')
    const [chart] = linkedParts(file, slide, 'chart')
    expect(file.archive.readText(chart!)).toContain('sz="1500"')
    const widest = (xml: string) =>
      Math.max(...[...xml.matchAll(/<a:ext cx="(\d+)"/g)].map(([, width]) => Number(width)))
    const [drawing] = linkedParts(file, slide, 'diagramDrawing')
    const alone = await openPptx(second)
    const [original] = linkedParts(alone, alone.deck.slides[0]!.path, 'diagramDrawing')
    expect(widest(file.archive.readText(drawing!)!)).toBeCloseTo(
      widest(alone.archive.readText(original!)!) * 0.75,
      -1,
    )
  })
})

describe('charts and tables on slides of another size', () => {
  const run = '<a:r><a:t>Sales</a:t></a:r>'
  test.each([
    ['nothing', '<c:title/>'],
    ['its place', '<c:title><c:layout/><c:overlay val="0"/></c:title>'],
    ['its words', `<c:title><c:tx><c:rich><a:bodyPr/><a:p>${run}</a:p></c:rich></c:tx></c:title>`],
    [
      'the size of some words',
      `<c:title><c:tx><c:rich><a:bodyPr/><a:p>${run}<a:r><a:rPr sz="1000"/><a:t>(unit)</a:t></a:r></a:p></c:rich></c:tx></c:title>`,
    ],
    [
      'a color',
      '<c:title><c:txPr><a:bodyPr/><a:p><a:pPr><a:defRPr><a:solidFill><a:srgbClr val="FF0000"/></a:solidFill></a:defRPr></a:pPr></a:p></c:txPr></c:title>',
    ],
  ])('text of a chart that says no size, with a title that says %s', async (_, title) => {
    const second = withParts(await made(wide, ...LISTS.addChart!), {
      'ppt/charts/chart1.xml': (xml) =>
        xml
          .replace(/<c:title\b[\s\S]*?<\/c:title>/, '')
          .replace(/<c:autoTitleDeleted\b[^>]*>/, '')
          .replace('<c:chart>', `<c:chart>${title}`),
    })
    const file = await openPptx(await merged(plan, second))
    const chart = file.deck.slides[3]!.elements.find((each) => each.type === 'chart')
    expect(chart).toMatchObject({ chart: { defaultTextPt: 7.5, titlePt: 13.5 } })
  })

  test('the space in which a 3D model stands stays as it is', async () => {
    const model =
      '<am3d:model3d xmlns:am3d="http://schemas.microsoft.com/office/drawing/2017/model3d"><am3d:pos x="8000" y="8000" z="8000"/><am3d:objViewport viewportSz="8000"/></am3d:model3d>'
    const second = withParts(wide, {
      'ppt/slides/slide1.xml': before(
        '</p:cSld>',
        `<p:extLst><p:ext uri="{0}">${model}</p:ext></p:extLst>`,
      ),
    })
    const file = await openPptx(await merged(plan, second))
    const xml = file.archive.readText(file.deck.slides[3]!.path)!
    expect(xml).toContain('<am3d:pos x="8000" y="8000" z="8000"/>')
    expect(xml).toContain('viewportSz="6000"')
  })

  test('sizes are added where the format has them', async () => {
    const second = withParts(await made(wide, ...LISTS.addChart!), {
      'ppt/charts/chart1.xml':
        '<c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart"><c:chart><c:plotArea><c:layout/></c:plotArea></c:chart></c:chartSpace>',
      'ppt/slides/slide1.xml': before(
        '</p:spTree>',
        tableXml(90, '<a:tc><a:txBody><a:bodyPr/><a:p/></a:txBody><a:extLst/></a:tc>'),
      ),
    })
    const file = await openPptx(await merged(plan, second))
    const { path } = file.deck.slides[3]!
    const [chart] = linkedParts(file, path, 'chart')
    expect(file.archive.readText(chart!)).toMatch(/<c:chartSpace [^>]*xmlns:a=.*<a:defRPr sz="750"/)
    expect(file.archive.readText(path)).toMatch(/<\/a:txBody><a:tcPr mar[^>]*><a:extLst\/><\/a:tc>/)
  })

  test('borders that come from the style of a table', async () => {
    const id = '{AAAAAAAA-0000-0000-0000-000000000000}'
    const side = (name: string) =>
      `<a:${name}><a:ln w="12700"><a:solidFill><a:srgbClr val="FF0000"/></a:solidFill></a:ln></a:${name}>`
    const withTable = (file: Uint8Array) =>
      withParts(file, {
        'ppt/tableStyles.xml': (xml) =>
          xml.replace(
            /<a:tblStyleLst\b([^>]*?)\/?>(?:<\/a:tblStyleLst>)?/,
            `<a:tblStyleLst$1><a:tblStyle styleId="${id}" styleName="Lines"><a:wholeTbl><a:tcStyle><a:tcBdr>${['left', 'right', 'top', 'bottom'].map(side).join('')}</a:tcBdr></a:tcStyle></a:wholeTbl></a:tblStyle></a:tblStyleLst>`,
          ),
        'ppt/slides/slide1.xml': before(
          '</p:spTree>',
          tableXml(90, `<a:tc><a:txBody><a:bodyPr/><a:p/></a:txBody><a:tcPr/></a:tc>`).replace(
            '<a:tblPr/>',
            `<a:tblPr><a:tableStyleId>${id}</a:tableStyleId></a:tblPr>`,
          ),
        ),
      })
    const file = await openPptx(await merged(withTable(plan), withTable(wide)))
    const widths = [0, 3].map((slide) => {
      const xml = file.archive.readText(file.deck.slides[slide]!.path)!
      const used = [...xml.matchAll(/<a:tableStyleId>([^<]+)/g)].at(-1)![1]!
      const styles = file.archive.readText('ppt/tableStyles.xml')!
      const own = styles.slice(styles.indexOf(`styleId="${used}"`)).split('</a:tblStyle>')[0]!
      return new Set([...own.matchAll(/<a:ln w="(\d+)"/g)].map(([, width]) => width))
    })
    expect(widths).toEqual([new Set(['12700']), new Set(['9525'])])
  })
})

describe('what belongs to the slides', () => {
  test('notes come as they are, and have one master', async () => {
    const second = withParts(
      await made(plan, { op: 'setNotes', target: { slide: 1 }, text: 'Speak slowly' }),
      { 'ppt/notesSlides/notesSlide1.xml': (xml) => xml.replace(/<a:rPr\b/, '<a:rPr b="1"') },
    )
    const first = await made(plan, { op: 'setNotes', target: { slide: 0 }, text: 'First' })
    for (const each of [plan, first]) {
      const file = await openPptx(await merged(each, second))
      expect(getSlideNotes(file.archive, file.deck.slides[4]!.path)).toBe('Speak slowly')
      const [notes] = linkedParts(file, file.deck.slides[4]!.path, 'notesSlide')
      expect(file.archive.readText(notes!)).toContain('<a:rPr b="1"')
      expect(linkedParts(file, notes!, 'slide')).toEqual([file.deck.slides[4]!.path])
      expect(partsIn(file, 'notesMasters')).toEqual(linkedParts(file, notes!, 'notesMaster'))
      expect(presentationOf(file).match(/<p:notesMasterId\b/g)).toHaveLength(1)
      const masters = ['slideMasters', 'notesMasters'].flatMap((folder) => partsIn(file, folder))
      const themes = masters.flatMap((master) => linkedParts(file, master, 'theme'))
      expect(new Set(themes).size).toBe(masters.length)
    }
  })

  test('notes come to a deck whose theme has pictures', async () => {
    const picture = '<a:blipFill><a:blip r:embed="rIdFill"/><a:stretch/></a:blipFill>'
    const names = 'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"'
    const first = withParts(plan, {
      'ppt/theme/theme1.xml': (xml) =>
        xml
          .replace('<a:theme ', `<a:theme ${names} `)
          .replace('</a:bgFillStyleLst>', picture + '$&'),
      'ppt/theme/_rels/theme1.xml.rels':
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rIdFill" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/image1.png"/></Relationships>',
    })
    const second = await made(plan, ...LISTS.setNotes!)
    const file = await openPptx(await merged(first, second))
    const [theme] = linkedParts(file, partsIn(file, 'notesMasters')[0]!, 'theme')
    expect(linkedParts(file, theme!, 'image')).toEqual(['ppt/media/image1.png'])
  })

  const sectioned = () => made(plan, { op: 'addSection', atSlideIndex: 1, name: 'Main' })
  test.each([
    ['both files', true, true, ['Default Section', 'Main', 'Default Section', 'Main']],
    ['the first file', true, false, ['Default Section', 'Main', 'Default Section']],
    ['the second file', false, true, ['Default Section', 'Default Section', 'Main']],
  ])('sections of %s', async (_, inFirst, inSecond, names) => {
    const second = inSecond ? await sectioned() : plan
    const file = await openPptx(await merged(inFirst ? await sectioned() : plan, second))
    const sections = getSections(file)
    expect(sections.map(({ name }) => name)).toEqual(names)
    expect(sections.flatMap(({ slideIndices }) => slideIndices)).toEqual([0, 1, 2, 3, 4, 5])
    expect(new Set(sections.map(({ id }) => id)).size).toBe(names.length)
  })

  test('custom shows, with another name when it is taken, and the buttons that start them', async () => {
    const shows = (...list: [number, string, number[]][]): Edit => ({
      op: 'setCustomShows',
      shows: list.map(([id, name, slideIndexes]) => ({ id, name, slideIndexes })),
    })
    const first = await made(plan, shows([0, 'Short', [1]]))
    const second = withParts(
      await made(plan, shows([0, 'Short', [2, 0]], [4, 'Long', [0, 1]]), textBox('Start')),
      {
        'ppt/slides/slide1.xml': (xml) =>
          xml
            .replace(
              /(<a:rPr\b[^>]*?)(?:\/>|>)(?=(?:(?!<a:rPr\b)[\s\S])*<a:t>Start)/,
              '$1><a:hlinkClick r:id="" action="ppaction://customshow?id=4"/>',
            )
            .replace(/(action="ppaction:\/\/customshow\?id=4"\/>)(?=<a:t>)/, '$1</a:rPr>'),
      },
    )
    const file = await openPptx(await merged(first, second))
    const all = readCustomShows(file)
    expect(all.map(({ name, slideIndexes }) => [name, slideIndexes])).toEqual([
      ['Short', [1]],
      ['Short (2)', [5, 3]],
      ['Long', [3, 4]],
    ])
    expect(new Set(all.map(({ id }) => id)).size).toBe(3)
    expect(file.archive.readText(file.deck.slides[3]!.path)).toContain(
      `customshow?id=${all[2]!.id}"`,
    )
  })

  test('links to another slide lead to its copy, and leave no hidden slides', async () => {
    const second = await made(
      plan,
      textBox('Go', { as: 'go' }),
      ...[0, 1].map((slide) => ({
        op: 'setLink',
        target: { slide: 0, el: slide ? { created: 'go' } : 'e_2' },
        link: { kind: 'slide', slideIndex: slide + 1 },
      })),
    )
    const file = await openPptx(await merged(await made(plan, LISTS.addBlankSlide![0]!), second))
    const slides = file.deck.slides.map(({ path }) => path)
    expect(linkedParts(file, slides[4]!, 'slide').sort()).toEqual([slides[5], slides[6]].sort())
    expect(partsIn(file, 'slides').sort()).toEqual([...slides].sort())
  })

  test('and so do links in the text', async () => {
    const link = { kind: 'slide', slideIndex: 2 }
    const title = { slide: 0, el: 'e_2' }
    const second = await made(plan, {
      op: 'setText',
      target: title,
      paragraphs: words('Go', { link }),
    })
    const file = await openPptx(await merged(plan, second))
    const { path } = file.deck.slides[3]!
    expect(linkedParts(file, path, 'slide')).toEqual([file.deck.slides[5]!.path])
  })

  test('transitions, animations, links to the web and hidden slides', async () => {
    const second = await made(
      plan,
      ...LISTS.addAnimation!,
      ...LISTS.setTransition!,
      {
        op: 'setLink',
        target: { slide: 0, el: 'e_2' },
        link: { kind: 'url', url: 'https://example.com/a?b=1&c=2' },
      },
      { op: 'setHidden', target: { slide: 1 }, hidden: true },
    )
    const file = await openPptx(await merged(plan, second))
    const alone = await openPptx(second)
    const xml = file.archive.readText(file.deck.slides[3]!.path)!
    expect(xml).toMatch(/<p:push\b/)
    expect(xml).toMatch(/<p:animEffect\b/)
    expect(xml).toBe(alone.archive.readText(alone.deck.slides[0]!.path))
    expect(linksOf(file, file.deck.slides[3]!.path)).toContainEqual(
      expect.objectContaining({ target: 'https://example.com/a?b=1&c=2', targetMode: 'External' }),
    )
    expect(file.archive.readText(file.deck.slides[4]!.path)).toMatch(/<p:sld\b[^>]*\sshow="0"/)
  })

  test('links to a place inside the file, which lead to no part', async () => {
    const second = withParts(plan, {
      'ppt/slides/_rels/slide1.xml.rels': linked(['rIdNote', 'hyperlink', '#_note1']),
    })
    const again = { op: 'duplicateSlide', target: { slide: { created: 'more', slide: 0 } } }
    const file = await openPptx(await made(plan, append(second, 'more'), again))
    for (const slide of [3, 4])
      expect(linksOf(file, file.deck.slides[slide]!.path)).toContainEqual(
        expect.objectContaining({ target: '#_note1' }),
      )
    expect(partsIn(file, 'slides')).toHaveLength(7)
  })

  test('footers, and the fields of numbers', async () => {
    const second = await made(plan, ...LISTS.applyHeaderFooter!)
    const file = await openPptx(await merged(plan, second))
    const texts = file.deck.slides[4]!.elements.map(textOf)
    expect(texts).toContain('Draft')
    const number = file.deck.slides[4]!.elements.at(-1)!
    expect('text' in number && number.text?.paragraphs[0]!.runs[0]!.field).toBe('slidenum')
  })
})

describe('comments', () => {
  const comment = (author: string, text: string): Edit => ({
    op: 'addComment',
    target: { slide: 0 },
    author,
    text,
  })
  const saidIn = (file: OpenedPptx, slide: number) =>
    getSlideComments(file.archive, file.deck.slides[slide]!.path).map(({ author, text }) => [
      author,
      text,
    ])

  test('come with their authors', async () => {
    const first = await made(plan, comment('Ann', 'From the first'))
    const second = await made(plan, comment('Bo', 'Look'), comment('Ann', 'Seen'))
    const file = await openPptx(await made(first, append(second), append(second)))
    expect(saidIn(file, 0)).toEqual([['Ann', 'From the first']])
    for (const slide of [3, 6])
      expect(saidIn(file, slide)).toEqual([
        ['Bo', 'Look'],
        ['Ann', 'Seen'],
      ])
    const authors = file.archive.readText('ppt/commentAuthors.xml')!
    const people = [...authors.matchAll(/<p:cmAuthor id="(\d+)" name="(\w+)"[^>]*lastIdx="(\d+)"/g)]
    expect(people.map(([, , name, last]) => [name, last])).toEqual([
      ['Ann', '3'],
      ['Bo', '2'],
    ])
    const numbers = [0, 3, 6].flatMap((slide) =>
      getSlideComments(file.archive, file.deck.slides[slide]!.path).map(
        ({ author, idx }) => `${author} ${idx}`,
      ),
    )
    expect(numbers).toEqual(['Ann 1', 'Bo 1', 'Ann 2', 'Bo 2', 'Ann 3'])
  })

  test('are refused when the first file has its authors under another name', async () => {
    const { 'ppt/commentAuthors.xml': authors, ...rest } = unzipSync(
      await made(plan, comment('Ann', 'Mine')),
    )
    const first = withParts(zipSync({ ...rest, 'ppt/people.xml': authors! }), {
      'ppt/_rels/presentation.xml.rels': (xml) => xml.replace('commentAuthors.xml', 'people.xml'),
    })
    expect(await edit(first, [append(await made(plan, comment('Bo', 'Look')))])).toMatchObject({
      status: 'unsupported',
      reason: expect.stringContaining('ppt/people.xml'),
    })
    expect(await edit(first, [append(plan)])).toMatchObject({ status: 'done' })
  })

  test('of an author who is not listed do not become those of another', async () => {
    const second = withParts(await made(plan, comment('Bo', 'Look')), {
      'ppt/commentAuthors.xml': (xml) => xml.replace(/<p:cmAuthor\b[^>]*\/>/, ''),
    })
    const file = await openPptx(await merged(await made(plan, comment('Ann', 'Mine')), second))
    const [mine, theirs] = [0, 3].map((slide) =>
      getSlideComments(file.archive, file.deck.slides[slide]!.path),
    )
    expect(theirs!.map(({ text }) => text)).toEqual(['Look'])
    expect(theirs![0]!.authorId).not.toBe(mine![0]!.authorId)
    expect((await edit(plan, [append(second)])).status).toBe('done')
  })

  test('come to a file that writes its authors in single quotes', async () => {
    const first = withParts(await made(plan, comment('Ann', 'Mine')), {
      'ppt/commentAuthors.xml': (xml) =>
        xml.replace(/<p:cmAuthor\b[^>]*>/, (tag) => tag.replaceAll('"', "'")),
    })
    const file = await openPptx(await merged(first, await made(plan, comment('Bo', 'Look'))))
    const authors = file.archive.readText('ppt/commentAuthors.xml')!
    expect([...authors.matchAll(/\sid="(\d+)" name="(\w+)"/g)].map(([, ...all]) => all)).toEqual([
      ['0', 'Ann'],
      ['1', 'Bo'],
    ])
    expect(saidIn(file, 3)).toEqual([['Bo', 'Look']])
  })

  const NEWER = 'http://schemas.microsoft.com/office/2018/10/relationships'
  const newer = (file: Uint8Array, person: string) => {
    const id = `{${person.padStart(8, '0')}-0000-0000-0000-000000000000}`
    const names =
      'xmlns:p188="http://schemas.microsoft.com/office/powerpoint/2018/8/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pc="http://schemas.microsoft.com/office/powerpoint/2013/main/command"'
    const says = (text: string) =>
      `<p188:txBody><a:bodyPr/><a:p><a:r><a:t>${text}</a:t></a:r></a:p></p188:txBody>`
    return withParts(file, {
      'ppt/authors.xml': `<p188:authorLst ${names}><p188:author id="${id}" name="Person ${person}" initials="P" userId="u${person}" providerId="None"/></p188:authorLst>`,
      'ppt/comments/modernComment_100_0.xml': `<p188:cmLst ${names}><p188:cm id="{0000000${person}-1111-0000-0000-000000000000}" authorId="${id}" created="2026-01-01T00:00:00"><pc:sldMkLst><pc:docMk/><pc:sldMk cId="7" sldId="256"/></pc:sldMkLst><p188:replyLst><p188:reply id="{0000000${person}-2222-0000-0000-000000000000}" authorId="${id}" created="2026-01-02T00:00:00">${says('Reply')}</p188:reply></p188:replyLst>${says('Question')}</p188:cm></p188:cmLst>`,
      'ppt/_rels/presentation.xml.rels': linked(['rIdAuthors', `${NEWER}/authors`, 'authors.xml']),
      'ppt/slides/_rels/slide1.xml.rels': linked([
        'rIdNewer',
        `${NEWER}/comments`,
        '../comments/modernComment_100_0.xml',
      ]),
      '[Content_Types].xml': typed(
        ['/ppt/authors.xml', 'application/vnd.ms-powerpoint.authors+xml'],
        ['/ppt/comments/modernComment_100_0.xml', 'application/vnd.ms-powerpoint.comments+xml'],
      ),
    })
  }

  test('of the newer kind come with replies and people, and know their slide', async () => {
    for (const first of [plan, newer(plan, '1')]) {
      const file = await openPptx(
        await made(first, append(newer(plan, '2')), append(newer(plan, '2'))),
      )
      const people = file.archive.readText('ppt/authors.xml')!
      expect(people.match(/name="Person 2"/g)).toHaveLength(1)
      expect(people.match(/<p188:author\b/g)).toHaveLength(first === plan ? 1 : 2)
      const numbers = [...presentationOf(file).matchAll(/<p:sldId id="(\d+)"/g)].map(([, id]) => id)
      for (const slide of [3, 6]) {
        const [part] = linkedParts(file, file.deck.slides[slide]!.path, 'comments')
        const xml = file.archive.readText(part!)!
        expect(xml).toContain(`sldId="${numbers[slide]}"`)
        expect(xml).toMatch(/<p188:reply\b[\s\S]*Reply/)
      }
      const ids = partsIn(file, 'comments').flatMap((part) =>
        [...file.archive.readText(part)!.matchAll(/<p188:(?:cm|reply) id="([^"]+)"/g)].map(
          ([, id]) => id,
        ),
      )
      expect(new Set(ids).size).toBe(first === plan ? 4 : 6)
    }
  })

  test('of the newer kind know the slide that was made as a copy of theirs', async () => {
    const copy = { op: 'duplicateSlide', target: { slide: 0 } }
    const file = await openPptx(await made(newer(plan, '1'), copy))
    const numbers = [...presentationOf(file).matchAll(/<p:sldId id="(\d+)"/g)].map(([, id]) => id)
    for (const slide of [0, 1]) {
      const [part] = linkedParts(file, file.deck.slides[slide]!.path, 'comments')
      expect(file.archive.readText(part!)).toContain(`sldId="${numbers[slide]}"`)
    }
  })
})

describe('what a deck carries beside its slides', () => {
  const style = (id: string, name: string, color: string) =>
    `<a:tblStyle styleId="${id}" styleName="${name}"><a:wholeTbl><a:tcStyle><a:tcBdr/><a:fill><a:solidFill><a:srgbClr val="${color}"/></a:solidFill></a:fill></a:tcStyle></a:wholeTbl></a:tblStyle>`
  const [SHARED, OWN] = [
    '{AAAAAAAA-0000-0000-0000-000000000000}',
    '{BBBBBBBB-0000-0000-0000-000000000000}',
  ]
  const withStyles = (file: Uint8Array, used: string, ...styles: string[]) =>
    withParts(file, {
      'ppt/tableStyles.xml': (xml) =>
        xml.replace(
          /<a:tblStyleLst\b([^>]*?)\/?>(?:<\/a:tblStyleLst>)?/,
          `<a:tblStyleLst$1>${styles.join('')}</a:tblStyleLst>`,
        ),
      'ppt/slides/slide1.xml': before(
        '</p:spTree>',
        tableXml(90, `<a:tc><a:txBody><a:bodyPr/><a:p/></a:txBody><a:tcPr/></a:tc>`).replace(
          '<a:tblPr/>',
          `<a:tblPr><a:tableStyleId>${used}</a:tableStyleId></a:tblPr>`,
        ),
      ),
    })

  test('styles of tables, each once, and another one under the same id gets its own', async () => {
    const first = withStyles(plan, SHARED, style(SHARED, 'Shared', '111111'))
    const other = [style(SHARED, 'Shared', '222222'), style(OWN, 'Own', '333333')]
    const file = await openPptx(
      await made(first, append(withStyles(plan, SHARED, ...other)), append(first)),
    )
    const list = file.archive.readText('ppt/tableStyles.xml')!
    const styles = new Map(
      [...list.matchAll(/<a:tblStyle\b[^>]*styleId="([^"]+)"[\s\S]*?srgbClr val="(\w+)"/g)].map(
        ([, id, color]) => [id!, color!],
      ),
    )
    expect([...styles.values()]).toEqual(['111111', '222222', '333333'])
    const colorOn = (slide: number) =>
      styles.get(
        /<a:tableStyleId>([^<]+)/.exec(file.archive.readText(file.deck.slides[slide]!.path)!)![1]!,
      )
    expect([0, 3, 6].map(colorOn)).toEqual(['111111', '222222', '111111'])
  })

  test('a style of tables that only the second file describes is not for the first', async () => {
    const [first, second] = [[], [style(SHARED, 'Shared', '111111')]].map((styles) =>
      withStyles(plan, SHARED, ...styles),
    )
    const file = await openPptx(await merged(first!, second!))
    const list = file.archive.readText('ppt/tableStyles.xml')!
    const described = [0, 3].map((slide) => {
      const xml = file.archive.readText(file.deck.slides[slide]!.path)!
      return list.includes(`styleId="${/<a:tableStyleId>([^<]+)/.exec(xml)![1]}"`)
    })
    expect(described).toEqual([false, true])
  })

  const FACE = 'Face One'
  const withFont = async (letters: string, file: Uint8Array, face = FACE) =>
    withParts(
      await made(file, textBox('ab', { paragraphs: words(letters, { fontFamily: face }) })),
      {
        'ppt/fonts/font1.fntdata': new Uint8Array(fontWith(letters)),
        [PRESENTATION]: before(
          '<p:defaultTextStyle>',
          `<p:embeddedFontLst><p:embeddedFont><p:font typeface="${face}"/><p:regular r:id="rIdFont"/></p:embeddedFont></p:embeddedFontLst>`,
        ),
        'ppt/_rels/presentation.xml.rels': linked(['rIdFont', 'font', 'fonts/font1.fntdata']),
        '[Content_Types].xml': typed(['fntdata', 'application/x-fontdata']),
      },
    )
  const fontsOf = (file: OpenedPptx) =>
    [
      ...presentationOf(file).matchAll(/<p:font typeface="([^"]+)"\/><p:regular r:id="([^"]+)"/g),
    ].map(([, face, id]) => {
      const link = file.archive.readRels(PRESENTATION).get(id!)!
      return [face, file.archive.readBytes(resolveTarget(PRESENTATION, link.target))]
    })

  test('fonts that the first file does not carry', async () => {
    const second = await withFont('xyz', plan, 'Face Two')
    for (const [first, own] of [
      [plan, []],
      [await withFont('abc', plan), [[FACE, fontWith('abc')]]],
    ] as const)
      expect(
        fontsOf(await openPptx(await merged(first, second))).map(([face, file]) => [
          face,
          Buffer.from(file as Uint8Array),
        ]),
      ).toEqual(
        [...own, ['Face Two', fontWith('xyz')]].map(([face, file]) => [
          face,
          Buffer.from(file as Uint8Array),
        ]),
      )
  })

  test.each([
    ['the same file', 'abc', 'abc', 'abc'],
    ['the one that has all letters, when it is there', 'abcxyz', 'xyz', 'abcxyz'],
    ['the one that has all letters, when it comes', 'xyz', 'abcxyz', 'abcxyz'],
  ])('of two files of one font, %s', async (_, first, second, kept) => {
    const file = await openPptx(
      await merged(await withFont(first, plan), await withFont(second, plan)),
    )
    const [[face, bytes] = [], ...more] = fontsOf(file)
    expect([face, more]).toEqual([FACE, []])
    expect(Buffer.from(bytes as Uint8Array).equals(fontWith(kept))).toBe(true)
  })

  test('but not a font of which neither file has all letters', async () => {
    const [first, second] = [await withFont('abc', plan), await withFont('xyz', plan)]
    expect(await edit(first, [textBox('ab'), append(second)])).toEqual({
      status: 'unsupported',
      edit: 1,
      reason: expect.stringMatching(/carry the font "Face One" \(regular\)/),
    })
  })

  const bold = async (file: Uint8Array, letters: string) =>
    made(file, textBox('bold', { paragraphs: words(letters, { fontFamily: FACE, bold: true }) }))
  const inBold = (file: Uint8Array, letters: string) =>
    withParts(file, {
      'ppt/fonts/font2.fntdata': new Uint8Array(fontWith(letters)),
      [PRESENTATION]: before('</p:embeddedFont>', '<p:bold r:id="rIdBold"/>'),
      'ppt/_rels/presentation.xml.rels': linked(['rIdBold', 'font', 'fonts/font2.fntdata']),
    })

  test.each([
    ['comes', 'done', 'abcxyz', (own: Uint8Array, other: Uint8Array) => [own, other]],
    ['comes', 'unsupported', 'xyz', (own: Uint8Array, other: Uint8Array) => [own, other]],
    ['is there', 'done', 'abcxyz', (own: Uint8Array, other: Uint8Array) => [other, own]],
    ['is there', 'unsupported', 'xyz', (own: Uint8Array, other: Uint8Array) => [other, own]],
  ])(
    'a bold font of one file only, which %s, is for the bold text of both: %s',
    async (_, status, letters, order) => {
      const own = await bold(await withFont('abc', plan), 'abc')
      const other = inBold(await withFont('abc', plan), letters)
      const [first, second] = order(own, other)
      expect(await edit(first!, [append(second!)])).toMatchObject({ status })
    },
  )

  test('fonts and shows stand where the format has them, also when a slide has an extension', async () => {
    const extension = '<p:extLst><p:ext uri="{00000000-0000-0000-0000-000000000000}"/></p:extLst>'
    const first = withParts(plan, {
      [PRESENTATION]: (xml) => xml.replace(/(<p:sldId\b[^>]*)\/>/, `$1>${extension}</p:sldId>`),
    })
    const show = { op: 'setCustomShows', shows: [{ id: 0, name: 'Short', slideIndexes: [0] }] }
    const file = await openPptx(await merged(first, await made(await withFont('abc', plan), show)))
    const order = [...presentationOf(file).matchAll(/<p:(sldSz|embeddedFontLst|custShowLst)\b/g)]
    expect(order.map(([, name]) => name)).toEqual(['sldSz', 'embeddedFontLst', 'custShowLst'])
  })

  test('letters that a font lacked in its own file are no reason to refuse', async () => {
    const first = inBold(await bold(await withFont('abc', plan), 'abc'), 'ab')
    const second = inBold(await bold(await withFont('abc', plan), 'a'), 'a')
    expect(await edit(first, [append(second)])).toMatchObject({ status: 'done' })
  })

  test('regular and bold stay what they are', async () => {
    const free = [...(await openPptx(plan)).archive.readRels(PRESENTATION).keys()].map((id) =>
      Number(id.replace('rId', '')),
    )
    const next = Math.max(...free) + 1
    const second = withParts(inBold(await withFont('abc', plan), 'xyz'), {
      [PRESENTATION]: (xml) =>
        xml.replace('"rIdFont"', `"rId${next + 1}"`).replace('"rIdBold"', `"rId${next}"`),
      'ppt/_rels/presentation.xml.rels': (xml) =>
        xml.replace('"rIdFont"', `"rId${next + 1}"`).replace('"rIdBold"', `"rId${next}"`),
    })
    const file = await openPptx(await merged(plan, second))
    const [, regular, bold] =
      /<p:regular r:id="([^"]+)"\/><p:bold r:id="([^"]+)"/.exec(presentationOf(file)) ?? []
    const links = file.archive.readRels(PRESENTATION)
    const bytes = [regular, bold].map((id) =>
      Buffer.from(file.archive.readBytes(resolveTarget(PRESENTATION, links.get(id!)!.target))!),
    )
    expect(bytes).toEqual([fontWith('abc'), fontWith('xyz')])
  })

  test('and a font may lack what only the prompts of a layout say', async () => {
    const shown = Object.entries(unzipSync(plan))
      .filter(([name]) => /^ppt\/(?:slides|charts)\/[^/]+\.xml$/.test(name))
      .flatMap(([, xml]) => [...strFromU8(xml).matchAll(/<(?:a:t|c:v)>([^<]*)/g)])
      .map(([, text]) => text)
      .join('')
    const withTheme = async (letters: string) =>
      withParts(await withFont(letters, plan), {
        'ppt/theme/theme1.xml': (xml) => xml.replace(/(<a:latin typeface=")[^"]*/g, `$1${FACE}`),
        'ppt/slideLayouts/slideLayout1.xml': (xml) =>
          xml.replace(/<a:t>[^<]*/, '<a:t>\u03a9 for the author'),
      })
    const file = await merged(await withTheme('ab'), await withTheme(`ab${shown}`))
    const [[, bytes] = []] = fontsOf(await openPptx(file))
    expect(Buffer.from(bytes as Uint8Array).equals(fontWith(`ab${shown}`))).toBe(true)
  })
})

describe('the parts of the new file', () => {
  test('are all there with the same bytes: pictures, media, workbooks, documents, models', async () => {
    const second = await made(
      plan,
      ...[
        'addPicture',
        'addMedia',
        'addNarration',
        'addOleObject',
        'addModel3d',
        'addSmartArt',
        'addInk',
      ].flatMap((op) => LISTS[op]!),
    )
    const [alone, file] = await Promise.all([second, merged(plan, second)].map(openEither))
    const bytesBehind = (of: OpenedPptx, slide: string) => {
      const [seen, waiting] = [new Set<string>(), [slide]]
      for (const part of waiting) {
        if (seen.has(part)) continue
        seen.add(part)
        waiting.push(
          ...linksOf(of, part)
            .filter(
              ({ type, targetMode }) => targetMode !== 'External' && !/\/slide\w*$/.test(type),
            )
            .map(({ target }) => resolveTarget(part, target)),
        )
      }
      return [...seen]
        .filter((name) => !name.endsWith('.xml'))
        .map((name) => Buffer.from(of.archive.readBytes(name)!).toString('base64'))
        .sort()
    }
    const counts = [0, 1, 2].map((slide) => {
      const [now, then] = [
        bytesBehind(file!, file!.deck.slides[slide + 3]!.path),
        bytesBehind(alone!, alone!.deck.slides[slide]!.path),
      ]
      expect(now).toEqual(then)
      return then.length
    })
    expect(counts[0]).toBeGreaterThan(6)
    expect(counts.slice(1)).toEqual([1, 1])
  })

  test('have names that differ in more than capitals', async () => {
    const picture = (slide: number, name: string) => ({
      [`ppt/slides/_rels/slide${slide}.xml.rels`]: linked([
        `rIdPicture`,
        'image',
        `../media/${name}`,
      ]),
    })
    const [image] = Object.entries(unzipSync(plan)).filter(([name]) =>
      /media\/image1\.png/.test(name),
    )
    const second = withParts(plan, {
      'ppt/media/image6.PNG': image![1],
      'ppt/media/image6.png': strToU8('another'),
      ...picture(1, 'image6.PNG'),
      ...picture(2, 'image6.png'),
    })
    const file = await openPptx(await made(plan, append(second), append(second)))
    const names = [...file.archive.entries.keys()].map((name) => name.toLowerCase())
    expect(new Set(names).size).toBe(names.length)
    for (const from of [3, 6]) {
      const bytes = [0, 1].map((slide) => {
        const links = linksOf(file, file.deck.slides[from + slide]!.path)
        const link = links.find(({ id }) => id === 'rIdPicture')!
        return file.archive.readBytes(resolveTarget('ppt/slides/slide1.xml', link.target))!
      })
      expect(Buffer.compare(bytes[0]!, image![1])).toBe(0)
      expect(strFromU8(bytes[1]!)).toBe('another')
    }
  })

  test('that a file has once are those of the first', async () => {
    const second = await made(
      wide,
      ...LISTS.setProperties!,
      ...LISTS.setShowSetup!,
      ...LISTS.setViewSettings!,
      ...LISTS.setMasterPlaceholder!,
    )
    const [first, now] = [unzipSync(plan), unzipSync(await merged(plan, second))]
    for (const name of ['docProps/core.xml', 'ppt/presProps.xml', 'ppt/viewProps.xml'])
      expect(strFromU8(now[name]!)).toBe(strFromU8(first[name]!))
    expect(Object.keys(now).filter((name) => /handoutMaster|custom\.xml/.test(name))).toEqual([])
  })
})

describe('a second file that is not taken', () => {
  const macros = withParts(plan, {
    'ppt/vbaProject.bin': strToU8('macros'),
    'ppt/_rels/presentation.xml.rels': linked([
      'rIdMacros',
      'http://schemas.microsoft.com/office/2006/relationships/vbaProject',
      'vbaProject.bin',
    ]),
    '[Content_Types].xml': typed(['bin', 'application/vnd.ms-office.vbaProject']),
  })
  const strict = (file: Uint8Array) =>
    withParts(file, {
      [PRESENTATION]: (xml) =>
        xml.replace(
          'http://schemas.openxmlformats.org/presentationml/2006/main',
          'http://purl.oclc.org/ooxml/presentationml/main',
        ),
    })
  test.each([
    ['macros', macros, /it has macros/],
    ['another format', sample('report.docx'), /only another PowerPoint file/],
    ['the strict kind of file', strict(plan), /saved as "Strict Open XML"/],
    ['no document at all', strToU8('hello'), /The second file: /],
  ])('because of %s: not supported, with the cause and no file', async (_, second, reason) => {
    expect(await edit(plan, [textBox('One'), append(second)])).toEqual({
      status: 'unsupported',
      edit: 1,
      reason: expect.stringMatching(reason),
    })
  })

  test('because it is broken: the edit failed', async () => {
    const broken = withParts(plan, { [PRESENTATION]: '<broken' })
    expect(await edit(plan, [textBox('One'), append(broken)])).toMatchObject({
      status: 'failed',
      edit: 1,
      step: 'open',
    })
  })

  test('because it has no slides: the edit failed', async () => {
    const empty = withParts(plan, {
      [PRESENTATION]: (xml) => xml.replace(/<p:sldIdLst>[\s\S]*?<\/p:sldIdLst>/, ''),
    })
    expect(await edit(plan, [append(empty)])).toMatchObject({
      status: 'failed',
      edit: 0,
      reason: expect.stringContaining('has no slides'),
    })
  })

  test('is told in the list of what is possible', async () => {
    const { pptx } = await capabilities()
    const found = pptx.find(({ op }) => op === 'append_document')
    expect(found).toMatchObject({
      supported: true,
      creates: 'document',
      fields: { required: ['op', 'bytes'] },
      limits: expect.stringMatching(/macros[\s\S]*font[\s\S]*properties of the file/),
    })
  })
})

describe('a second file that is written in another way', () => {
  const every = (file: Uint8Array, what: RegExp, change: (xml: string) => string) =>
    withParts(
      file,
      Object.fromEntries(
        Object.keys(unzipSync(file)).flatMap((name) => (what.test(name) ? [[name, change]] : [])),
      ),
    )
  const renamed = (file: Uint8Array, was: string, now: string) => {
    const { [was]: bytes, ...rest } = unzipSync(file)
    return zipSync({ ...rest, [now]: bytes! })
  }
  const PICTURE = 'ppt/media/image1.png'
  const RELS = 'ppt/slides/_rels/slide2.xml.rels'
  const OTHER_RELS = 'ppt/slides/_rels/Slide2.xml.rels'
  const picturesOf = (file: OpenedPptx, from: number) =>
    file.deck.slides.slice(from).map(({ path }) =>
      linkedParts(file, path, 'image').map((part) => {
        const bytes = file.archive.readBytes(part)
        return bytes && Buffer.from(bytes).toString('base64')
      }),
    )
  const other = withParts(plan, { [PICTURE]: strToU8('the picture of the second file') })

  test.each([
    [
      'attributes in single quotes',
      every(other, /\.(?:xml|rels)$/, (xml) =>
        xml.replace(/<[^!?][^>]*>/g, (tag) => tag.replace(/="([^"']*)"/g, "='$1'")),
      ),
    ],
    [
      'the name of a part in other capitals than its link',
      withParts(other, { [RELS]: (xml) => xml.replace('image1.png', 'IMAGE1.PNG') }),
    ],
    [
      'the name of a slide in other capitals than its link',
      renamed(renamed(other, 'ppt/slides/slide2.xml', 'ppt/slides/Slide2.xml'), RELS, OTHER_RELS),
    ],
    [
      'the name of a part with escaped letters',
      withParts(renamed(other, PICTURE, 'ppt/media/my%20image.png'), {
        [RELS]: (xml) => xml.replace('image1.png', 'my%20image.png'),
      }),
    ],
  ])('%s', async (_, second) => {
    const file = await openPptx(await merged(plan, second))
    expect(titlesOf(file)).toEqual([...PLAN, ...PLAN])
    expect(picturesOf(file, 3)).toEqual(picturesOf(await openPptx(other), 0))
    expect(picturesOf(file, 0).slice(0, 3)).toEqual(picturesOf(await openPptx(plan), 0))
  })

  test('a link to a picture that is missing does not find one of the first file', async () => {
    const { [PICTURE]: _, ...rest } = unzipSync(other)
    const file = await openPptx(await merged(plan, zipSync(rest)))
    expect(picturesOf(file, 3).flat().filter(Boolean)).toEqual([])
  })

  test('numbers of layouts and masters stay in what the format allows', async () => {
    const file = await openPptx(await merged(plan, await themed(plan, 'Ours')))
    const numbers = [PRESENTATION, ...partsIn(file, 'slideMasters')].flatMap((part) =>
      [
        ...file.archive.readText(part)!.matchAll(/<p:sld(?:Master|Layout)Id\b[^>]*?\sid="(\d+)"/g),
      ].map(([, id]) => Number(id)),
    )
    expect(new Set(numbers).size).toBe(numbers.length)
    expect(numbers.every((id) => id >= 2 ** 31 && id < 2 ** 32)).toBe(true)
  })
})

describe('one list with other edits', () => {
  const setText = (slide: unknown, text: string): Edit => ({
    op: 'setText',
    target: { slide, el: 'e_2' },
    paragraphs: words(text),
  })
  const inMore = (slide: number | string) => ({ created: 'more', slide })
  const titles = async (...edits: Edit[]) => titlesOf(await openPptx(await made(plan, ...edits)))

  test('finds a slide of the second file as it is called there, whatever came between', async () => {
    expect(
      await titles(
        setText(0, 'first'),
        append(plan, 'more'),
        { op: 'deleteSlide', target: { slide: 1 } },
        { op: 'moveSlide', target: { slide: inMore(2) }, to: 0 },
        setText(inMore(2), 'last of the second'),
        setText(inMore('s_1'), 'first of the second'),
        setText(2, 'last of the first'),
        { op: 'duplicateSlide', target: { slide: inMore(1) }, as: 'copy' },
        setText({ created: 'copy' }, 'copy'),
      ),
    ).toEqual([
      'last of the second',
      'first',
      'last of the first',
      'first of the second',
      PLAN[1],
      'copy',
    ])
  })

  test('keeps the slides of two files apart', async () => {
    const list = [
      append(plan, 'more'),
      append(plan, 'most'),
      setText({ created: 'most', slide: 0 }, 'x'),
    ]
    expect(await titles(...list, setText(inMore(0), 'y'))).toEqual([
      ...PLAN,
      'y',
      ...PLAN.slice(1),
      'x',
      ...PLAN.slice(1),
    ])
  })

  test('takes the file as text in base64 as well', async () => {
    expect(await titles(append(Buffer.from(plan).toString('base64')))).toEqual([...PLAN, ...PLAN])
  })

  test.each([
    ['a slide that is not there', inMore(3), /no slide 3/],
    ['no slide', { created: 'more' }, /names a whole file/],
    ['a name that no edit gave', { created: 'none', slide: 0 }, /none/],
  ])('fails on %s', async (_, slide, reason) => {
    expect(await edit(plan, [append(plan, 'more'), setText(slide, 'x')])).toMatchObject({
      status: 'failed',
      edit: 1,
      step: 'address',
      reason: expect.stringMatching(reason),
    })
  })

  test('fails on a slide of the second file that an earlier edit took away', async () => {
    const list = [append(plan, 'more'), { op: 'deleteSlide', target: { slide: inMore(1) } }]
    expect(await edit(plan, [...list, setText(inMore(1), 'x')])).toMatchObject({
      status: 'failed',
      edit: 2,
      earlierEdit: 1,
      step: 'address',
    })
  })

  test('deletes a comment of the second file by the number that it has there', async () => {
    const comment = (author: string): Edit => ({ ...LISTS.addComment![0]!, author }) as Edit
    const [first, second] = [await made(plan, comment('Ann')), await made(plan, comment('Bo'))]
    const remove = { op: 'deleteComment', target: { slide: inMore(0) }, authorId: 0, idx: 1 }
    const file = await openPptx(await made(first, append(second, 'more'), remove))
    const amounts = [0, 3].map(
      (slide) => getSlideComments(file.archive, file.deck.slides[slide]!.path).length,
    )
    expect(amounts).toEqual([1, 0])
  })

  test('names of layouts keep to those of the first file', async () => {
    const list = async (...more: Edit[]) => {
      const layout = (await openPptx(plan)).archive.readText('ppt/slideLayouts/slideLayout1.xml')!
      const name = /<p:cSld name="([^"]+)"/.exec(layout)![1]!
      const file = await openPptx(
        await made(plan, ...more, {
          op: 'addSlideWithLayout',
          target: { slide: 0 },
          layout: name,
        }),
      )
      return linkedParts(file, file.deck.slides[1]!.path, 'slideLayout')
    }
    expect(await list(append(await themed(plan, 'Ours')))).toEqual(await list())
  })

  test('says which places changed: the new slides, and the rest is as it was', async () => {
    const answer = await edit(plan, [append(await themed(plan, 'Ours'))])
    if (answer.status !== 'done') throw new Error(answer.reason)
    const slides = answer.changes.filter(({ after }) => after && 'slide' in after)
    expect(slides).toEqual([3, 4, 5].map((slide) => ({ edit: 0, before: null, after: { slide } })))
    const parts = answer.changes.flatMap(({ after }) =>
      after && 'part' in after ? after.part : [],
    )
    expect(parts).toEqual(
      expect.arrayContaining([PRESENTATION, 'ppt/slideMasters/slideMaster2.xml']),
    )
    const [then, now] = [unzipSync(plan), unzipSync(answer.bytes)]
    for (const [name, bytes] of Object.entries(then))
      if (
        ![PRESENTATION, 'ppt/_rels/presentation.xml.rels', '[Content_Types].xml'].includes(name) &&
        !name.endsWith('/')
      )
        expect([name, Buffer.compare(bytes, now[name]!)]).toEqual([name, 0])
  })

  test('adds a file after edits of every kind, and edits it after that', async () => {
    const full = inRepo('packages/pptx-engine/tests/fixtures/01_standard_business.pptx')
    const answer = await edit(plan, [
      ...LISTS.setTableStyle!,
      ...LISTS.setSections!,
      append(full, 'more'),
      { ...LISTS.addChart![0]!, target: { slide: inMore(0) } } as Edit,
      { op: 'setNotes', target: { slide: inMore(0) }, text: 'New' },
      {
        op: 'applyTheme',
        name: 'All',
        colors: LISTS.applyTheme![0]!.colors,
      },
    ])
    expect(answer.status).toBe('done')
    const { slides } = deckIn(await read(bytesOf(answer)))
    expect(slides[3]).toMatchObject({ notes: 'New' })
  })
})

describe('the check', () => {
  test.each([
    ['a picture', 'ppt/slides/slide5.xml', /<p:pic>[\s\S]*?<\/p:pic>/, 1],
    ['the notes', 'ppt/notesSlides/notesSlide1.xml', /Speak slowly/, 0],
    ['the comment "Look"', 'ppt/comments/comment1.xml', /<p:cm [\s\S]*<\/p:cm>/, 0],
  ])('refuses a file that lost %s of the second one', async (what, part, pattern, slide) => {
    const second = await made(
      plan,
      { op: 'setNotes', target: { slide: 0 }, text: 'Speak slowly' },
      ...LISTS.addComment!,
    )
    const answer = await edit(plan, [append(second)], (saved) =>
      withParts(saved, { [part]: (xml) => xml.replace(pattern, '') }),
    )
    expect(answer).toMatchObject({
      status: 'failed',
      step: 'check',
      reason: expect.stringContaining(
        `has lost ${what} of slide ${slide} of the file that Edit 0 (append_document) appends`,
      ),
      places: [],
    })
  })
})
