import { unzipSync } from 'fflate'
import { describe, expect, test } from 'vitest'
import { parseDocx, type Block } from '@genoffice/docx-engine'
import type { DocumentContent, Edit } from '../contract'
import { fontWith } from './decks'
import {
  blank,
  control,
  documentOf,
  expectTheRestAsItWas,
  field,
  paragraph,
  pictureOf,
  report,
  reviewed,
  run,
  sheet,
  table,
} from './documents'
import { PIXEL } from './every-edit'
import { bytesOf, sample, xmlOf } from './library'
import { before, linked, typed, withParts } from './parts'
import { documentIn, openSession } from './session'

const { edit, read } = openSession()
const MAIN = 'word/document.xml'
const STYLES = 'word/styles.xml'
const SETTINGS = 'word/settings.xml'
const RELS = 'word/_rels/document.xml.rels'
const TYPES = '[Content_Types].xml'
const WORD = 'application/vnd.openxmlformats-officedocument.wordprocessingml'

const append = (bytes: unknown, as?: string): Edit => ({
  op: 'append_document',
  bytes,
  ...(as !== undefined && { as }),
})
const made = async (source: Uint8Array, ...edits: Edit[]) => bytesOf(await edit(source, edits))
const merged = (first: Uint8Array, second: Uint8Array) => made(first, append(second))
const contentOf = async (file: Uint8Array) => documentIn(await read(file))
const textsOf = ({ blocks }: DocumentContent) => blocks.map(({ text }) => text)

const wordsOf = ({ runs = [] }: Block) => runs.map(({ text }) => text).join('')
const blocksOf = async (file: Uint8Array) =>
  (await parseDocx(file)).blocks.filter(({ hidden, docxIndex }) => !hidden && docxIndex !== null)
async function shownAs(file: Uint8Array, text: string) {
  const block = (await blocksOf(file)).findLast((each) => wordsOf(each) === text)
  if (!block) throw new Error(`"${text}" is not in the file.`)
  const { type, level, styleId, format } = block
  const { sizeHalfPoints, fonts, color } = block.runs![0]!.effective!
  const { spacing, align } = format!.effective!
  return {
    look: {
      type,
      level,
      size: sizeHalfPoints / 2,
      font: fonts.ascii,
      eastAsia: fonts.eastAsia,
      color,
      align,
      after: spacing.after,
      line: spacing.line?.raw,
    },
    styleId,
  }
}
const withStyles = (file: Uint8Array, ...changes: [RegExp | string, string][]) =>
  withParts(file, {
    [STYLES]: (xml) => changes.reduce((now, [was, then]) => now.replace(was, then), xml),
  })
const styled = (style: string, text: string) => paragraph(run(text), `<w:pStyle w:val="${style}"/>`)
const words = (text: string) => paragraph(run(text))
const all = (xml: string, pattern: RegExp) => [...xml.matchAll(pattern)].map(([, found]) => found!)
const first = documentOf(styled('Heading1', 'Ours'), words('Our text'))
const sectionsIn = (file: Uint8Array) =>
  all(xmlOf(file, MAIN), /(<w:sectPr\b[\s\S]*?<\/w:sectPr>)/g)

describe('the second file', () => {
  test('begins on a new page, behind everything of the first', async () => {
    const file = await contentOf(await merged(report, reviewed))
    const [ours, theirs] = [await contentOf(report), await contentOf(reviewed)]
    expect(textsOf(file)).toEqual([...textsOf(ours), ...textsOf(theirs)])
    expect(file.sections.map(({ firstBlock, startType }) => [firstBlock, startType])).toEqual([
      [0, ours.sections[0]!.startType],
      [ours.blocks.length, 'nextPage'],
    ])
  })

  test('begins on a new page behind a table as well, with nothing to see in between', async () => {
    const file = await merged(documentOf(words('One'), table([words('Cell')])), first)
    const { sections, blocks } = await contentOf(file)
    expect(sections.map(({ firstBlock }) => firstBlock)).toEqual([0, blocks.length - 2])
    expect(blocks[2]).toMatchObject({ text: '' })
    expect(xmlOf(file, MAIN)).toContain('<w:spacing w:before="0" w:after="0" w:line="20"')
  })

  test('leaves a text box at the end of the first file in sight', async () => {
    const box = paragraph(
      `<w:r><w:pict xmlns:v="urn:schemas-microsoft-com:vml"><v:shape id="s1" style="width:120pt;height:40pt"><v:textbox><w:txbxContent>${words('Boxed')}</w:txbxContent></v:textbox></v:shape></w:pict></w:r>`,
    )
    const ends = documentOf(words('One'), box)
    const [was, now] = [await blocksOf(ends), await blocksOf(await merged(ends, first))]
    expect(now[1]!.type).toBe(was[1]!.type)
    expect(now[1]!.type).not.toBe('sectionBreak')
  })

  test('leaves a chart at the end of the first file in sight', async () => {
    const series = [{ name: 'S', values: [1] }]
    const chart = { op: 'insert_chart', kind: 'bar', title: 'T', categories: ['A'], series }
    const ends = await made(first, { ...chart, afterBlockIndex: 1 })
    const last = async (file: Uint8Array) => (await contentOf(file)).blocks[2]
    expect(await last(ends)).toMatchObject({ chart: { categories: ['A'] } })
    expect(await last(await merged(ends, first))).toEqual(await last(ends))
  })

  test('does not take what stands last in the first file as a tracked insertion', async () => {
    const inserted = `<w:ins w:id="1" w:author="Ann" w:date="2026-01-01T00:00:00Z">${words('Last')}</w:ins>`
    const file = await contentOf(await merged(documentOf(words('One'), inserted), first))
    const second = file.sections[1]!.firstBlock
    expect(textsOf(file).indexOf('Last')).toBeLessThan(second)
    expect(textsOf(file)[second]).toBe('Ours')
  })

  test('starts on an odd page when it said so', async () => {
    const odd = documentOf(words('Theirs'), sheet('<w:type w:val="oddPage"/>'))
    expect((await contentOf(await merged(first, odd))).sections[1]).toMatchObject({
      startType: 'oddPage',
    })
  })
})

describe('styles', () => {
  const bigRed = '<w:rPr><w:color w:val="CC0000"/><w:sz w:val="60"/></w:rPr></w:style>'
  const HEADING =
    /(w:styleId="Heading1">(?:(?!<w:rPr>|<\/w:style>)[\s\S])*)(?:<w:rPr>[\s\S]*?<\/w:rPr>)?<\/w:style>/
  const theirs = withStyles(
    documentOf(styled('Heading1', 'Theirs'), words('Their text'), field('TOC \\o "1-3"', '-')),
    [HEADING, `$1${bigRed}`],
  )

  test('of the same name and another look get a name of their own', async () => {
    const file = await merged(first, theirs)
    const [ours, now] = [await shownAs(file, 'Ours'), await shownAs(file, 'Theirs')]
    expect(ours).toEqual(await shownAs(first, 'Ours'))
    expect(now.look).toEqual((await shownAs(theirs, 'Theirs')).look)
    expect(now.look).toMatchObject({ size: 30, color: 'CC0000', type: 'heading', level: 1 })
    const { styles } = await contentOf(file)
    expect(styles.find(({ id }) => id === now.styleId)).toMatchObject({
      name: 'Heading 1 (2)',
      headingLevel: 1,
    })
  })

  test('of the same name in a third file get the next one', async () => {
    const other = withStyles(theirs, ['CC0000', '0000CC'])
    const file = await made(first, append(theirs), append(other))
    expect((await shownAs(file, 'Theirs')).look.color).toBe('0000CC')
    expect((await contentOf(file)).styles.map(({ name }) => name)).toEqual(
      expect.arrayContaining(['Heading 1 (2)', 'Heading 1 (3)']),
    )
  })

  test('that are the same in both files are there once', async () => {
    const file = await merged(first, documentOf(styled('Heading1', 'Theirs')))
    expect(xmlOf(file, STYLES)).toBe(xmlOf(first, STYLES))
    expect((await shownAs(file, 'Theirs')).styleId).toBe('Heading1')
  })

  test('keep a heading a heading when only its name says that it is one', async () => {
    const nameOnly = withStyles(theirs, [
      /(w:styleId="Heading1">[\s\S]*?)<w:outlineLvl[^>]*>/,
      '$1',
    ])
    const { look } = await shownAs(await merged(first, nameOnly), 'Theirs')
    expect(look).toMatchObject({ type: 'heading', level: 1 })
  })

  test('that one is based on, or that comes next, come along', async () => {
    const based =
      '<w:style w:type="paragraph" w:customStyle="1" w:styleId="Loud"><w:name w:val="Loud"/><w:basedOn w:val="Heading1"/><w:next w:val="Heading1"/><w:rPr><w:b/></w:rPr></w:style></w:styles>'
    const second = withStyles(
      documentOf(styled('Loud', 'Very')),
      [HEADING, `$1${bigRed}`],
      ['</w:styles>', based],
    )
    const file = await merged(first, second)
    expect((await shownAs(file, 'Very')).look).toEqual((await shownAs(second, 'Very')).look)
    expect(xmlOf(file, STYLES)).toMatch(
      /<w:basedOn w:val="Heading1_2"\/><w:next w:val="Heading1_2"\/>/,
    )
  })

  const DEFAULTS = /<w:docDefaults>[\s\S]*<\/w:docDefaults>/
  const other =
    '<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Georgia" w:hAnsi="Georgia"/><w:sz w:val="28"/></w:rPr></w:rPrDefault>' +
    '<w:pPrDefault><w:pPr><w:spacing w:after="300" w:line="360" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>'
  const unlike = (...blocks: string[]) => withStyles(documentOf(...blocks), [DEFAULTS, other])

  test('give text without a style what the defaults of its file say', async () => {
    const second = unlike(words('Plain'), styled('Heading1', 'Head'))
    const file = await merged(first, second)
    expect((await shownAs(file, 'Plain')).look).toMatchObject({
      size: 14,
      font: 'Georgia',
      after: 300,
      line: 360,
      align: 'left',
    })
    expect((await shownAs(file, 'Head')).look).toMatchObject({ font: 'Georgia', line: 360 })
    expect(await shownAs(file, 'Our text')).toEqual(await shownAs(first, 'Our text'))
  })

  test('switch off the ligatures that only the first file has', async () => {
    const joining = withStyles(first, [
      /<w:rPrDefault>\s*<w:rPr>/,
      '$&<w14:ligatures xmlns:w14="http://schemas.microsoft.com/office/word/2010/wordml" w14:val="standardContextual"/>',
    ])
    const styles = xmlOf(await merged(joining, documentOf(words('Plain'))), STYLES)
    expect(all(styles, /<w14:ligatures\b[^>]*?\sw14:val="(\w+)"/g)).toEqual([
      'standardContextual',
      'none',
    ])
    expect(styles).not.toMatch(/<w14:ligatures\b[^>]*?\sw:val/)
  })

  test('keep an entry of a table of contents one, when its style gets another name', async () => {
    const entry = (indent: number) =>
      withStyles(documentOf(styled('TOC1', 'Head'), words('Text')), [
        '</w:styles>',
        `<w:style w:type="paragraph" w:styleId="TOC1"><w:name w:val="toc 1"/><w:basedOn w:val="Normal"/><w:pPr><w:ind w:left="${indent}"/></w:pPr></w:style></w:styles>`,
      ])
    const file = await merged(await merged(entry(0), entry(300)), entry(600))
    const labels = (await blocksOf(file)).map(({ label }) => label)
    expect(labels.slice(0, 4)).toEqual(['TOC entry', undefined, 'TOC entry', undefined])
    expect(textsOf(await contentOf(file)).join()).toBe('Head,Text,Head,Text,Head,Text')
  })

  test('leave the text of a table what the style of the table says', async () => {
    const LOUD =
      '<w:style w:type="table" w:customStyle="1" w:styleId="LoudTable"><w:name w:val="Loud Table"/><w:pPr><w:spacing w:after="40"/></w:pPr><w:rPr><w:sz w:val="44"/></w:rPr>' +
      '<w:tblStylePr w:type="firstRow"><w:rPr><w:sz w:val="52"/></w:rPr></w:tblStylePr></w:style></w:styles>'
    const rows = table([words('Top')], [words('Below')]).replace(
      '<w:tblPr/>',
      '<w:tblPr><w:tblStyle w:val="LoudTable"/><w:tblLook w:val="0020" w:firstRow="1" w:lastRow="0" w:firstColumn="0" w:lastColumn="0" w:noHBand="1" w:noVBand="1"/></w:tblPr>',
    )
    const second = withStyles(unlike(rows, words('End')), ['</w:styles>', LOUD])
    const cells = async (file: Uint8Array) => {
      const { table } = (await blocksOf(file)).findLast(({ type }) => type === 'table')!
      return table!.rows.map(([cell]) => {
        const [{ effective, runs }] = cell!.richParas as never as [
          { effective: { spacing: { after: number; line: { raw: number } } }; runs: Block['runs'] },
        ]
        const { sizeHalfPoints, fonts } = runs![0]!.effective!
        return [sizeHalfPoints, fonts.ascii, effective.spacing.after, effective.spacing.line.raw]
      })
    }
    const file = await merged(first, second)
    expect(await cells(file)).toEqual(await cells(second))
    expect(await cells(file)).toEqual([
      [52, 'Georgia', 40, 360],
      [44, 'Georgia', 40, 360],
    ])
  })

  test('leave the font of a table when only the East Asian font of the defaults differs', async () => {
    const eastAsian = (font: string, ...blocks: string[]) =>
      withStyles(documentOf(...blocks), [
        DEFAULTS,
        `<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="${font}"/></w:rPr></w:rPrDefault></w:docDefaults>`,
      ])
    const second = withStyles(
      eastAsian(
        'SimSun',
        table([words('Cell')]).replace(
          '<w:tblPr/>',
          '<w:tblPr><w:tblStyle w:val="Arial"/></w:tblPr>',
        ),
        words('End'),
      ),
      [
        '</w:styles>',
        '<w:style w:type="table" w:customStyle="1" w:styleId="Arial"><w:name w:val="Arial"/><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial"/></w:rPr></w:style></w:styles>',
      ],
    )
    const file = await merged(eastAsian('Malgun Gothic', words('Ours')), second)
    expect(xmlOf(file, MAIN)).toMatch(
      /<w:tblStyle w:val="Arial"\/>(?:(?!w:rFonts)[\s\S])*<w:pStyle w:val="Normal_2"\/>(?:(?!w:rFonts)[\s\S])*>Cell</,
    )
    const [, normal] = /<w:style [^>]*w:styleId="Normal_2"[^>]*>([\s\S]*?)<\/w:style>/.exec(
      xmlOf(file, 'word/styles.xml'),
    )!
    expect(normal).toContain('<w:rFonts w:eastAsia="SimSun"/>')
  })

  const withDefaults = (properties: string) =>
    withStyles(documentOf(words('Ours')), [
      DEFAULTS,
      `<w:docDefaults><w:pPrDefault><w:pPr>${properties}</w:pPr></w:pPrDefault></w:docDefaults>`,
    ])

  test('do not take an indent in characters or automatic spacing from the first file', async () => {
    const styles = xmlOf(
      await merged(
        withDefaults(
          '<w:spacing w:beforeAutospacing="1"/><w:ind w:firstLine="420" w:firstLineChars="200"/>',
        ),
        first,
      ),
      STYLES,
    )
    const [theirs] = all(styles, /(<w:style [^>]*w:styleId="Normal_2"[\s\S]*?<\/w:style>)/g)
    expect(theirs).toContain('w:beforeAutospacing="0"')
    expect(theirs).toContain('w:firstLineChars="0"')
  })

  test('refuse the file when the first gives all text what cannot be switched off', async () => {
    const boxed = withDefaults(
      '<w:pBdr><w:bottom w:val="single" w:sz="4" w:space="1" w:color="auto"/></w:pBdr>',
    )
    expect(await edit(boxed, [append(first)])).toMatchObject({
      status: 'unsupported',
      edit: 0,
      reason: expect.stringContaining('cannot switch off'),
    })
  })

  test('take the style "Normal" for the default when no style says that it is', async () => {
    const second = withStyles(documentOf(words('Plain')), [
      / w:default="1"( w:styleId="Normal">[\s\S]*?)<\/w:style>/,
      '$1<w:rPr><w:sz w:val="50"/></w:rPr></w:style>',
    ])
    expect((await shownAs(await merged(first, second), 'Plain')).look).toMatchObject({ size: 25 })
  })

  test('are said where the default style of the first file is another one', async () => {
    const PLAIN = '<w:style w:type="paragraph" w:styleId="Plain"><w:name w:val="Plain"/></w:style>'
    const GRID =
      '<w:style w:type="table" w:styleId="Grid"><w:name w:val="Grid"/><w:tblPr><w:tblInd w:w="0" w:type="dxa"/></w:tblPr></w:style>'
    const LOUD =
      '<w:style w:type="table" w:default="1" w:styleId="Loud"><w:name w:val="Loud"/><w:rPr><w:sz w:val="70"/></w:rPr></w:style>'
    const usual = (style: string) => style.replace(' w:styleId', ' w:default="1" w:styleId')
    const stylesAre = (styles: string, ...blocks: string[]) =>
      withStyles(documentOf(...blocks), [/<w:style [\s\S]*(?=<\/w:styles>)/, styles])
    const ours = stylesAre(
      `<w:style w:type="paragraph" w:default="1" w:styleId="Wide"><w:name w:val="Wide"/><w:pPr><w:spacing w:line="480" w:lineRule="auto"/></w:pPr></w:style>${PLAIN}${LOUD}${GRID}`,
      words('Ours'),
    )
    const blocks = [words('Text'), table([words('Cell')]), words('End')]
    const text = xmlOf(await merged(ours, stylesAre(usual(PLAIN) + usual(GRID), ...blocks)), MAIN)
    expect(all(text, /<w:pStyle w:val="(\w+)"/g)).toEqual(['Plain', 'Plain', 'Plain'])
    expect(all(text, /<w:tblStyle w:val="(\w+)"/g)).toEqual(['Grid'])
    const without = await merged(ours, stylesAre(usual(PLAIN), ...blocks))
    expect(all(xmlOf(without, MAIN), /<w:tblStyle w:val="(\w+)"/g)).toEqual(['TableNormal'])
    expect(xmlOf(without, STYLES)).toContain('w:styleId="TableNormal"')
  })

  test('count the bands of a table as its style says', async () => {
    const band = (type: string, font: string) =>
      `<w:tblStylePr w:type="${type}"><w:rPr><w:rFonts w:ascii="${font}" w:hAnsi="${font}"/></w:rPr></w:tblStylePr>`
    const rows = table([words('a')], [words('b')], [words('c')]).replace(
      '<w:tblPr/>',
      '<w:tblPr><w:tblStyle w:val="Banded"/><w:tblLook w:firstRow="0" w:lastRow="0" w:firstColumn="0" w:lastColumn="0" w:noHBand="0" w:noVBand="1"/></w:tblPr>',
    )
    const second = withStyles(unlike(rows, words('End')), [
      '</w:styles>',
      `<w:style w:type="table" w:styleId="Banded"><w:name w:val="Banded"/><w:tblPr><w:tblStyleRowBandSize w:val="2"/></w:tblPr>${band('band1Horz', 'Arial')}${band('band2Horz', 'Impact')}</w:style></w:styles>`,
    ])
    const text = xmlOf(await merged(first, second), MAIN)
    const fonts = all(text, /<w:rFonts w:ascii="(\w+)"(?:(?!<w:rFonts )[\s\S])*?<w:t[^>]*>[abc]</g)
    expect(fonts).toEqual(['Arial', 'Arial', 'Impact'])
  })

  test('hold in a table that does not say which of its rows are special', async () => {
    const second = withStyles(
      documentOf(
        table([words('Head')], [words('Cell')]).replace(
          '<w:tblPr/>',
          '<w:tblPr><w:tblStyle w:val="Loud"/></w:tblPr>',
        ),
      ),
      ['<w:sz w:val="20"/>', '<w:sz w:val="28"/>'],
      [
        '</w:styles>',
        '<w:style w:type="table" w:styleId="Loud"><w:name w:val="Loud"/><w:tblStylePr w:type="firstRow"><w:rPr><w:sz w:val="40"/></w:rPr></w:tblStylePr><w:tblStylePr w:type="band1Vert"><w:rPr><w:sz w:val="70"/></w:rPr></w:tblStylePr></w:style></w:styles>',
      ],
    )
    const [, head, cell] = xmlOf(await merged(first, second), MAIN).split('<w:tc>')
    expect(head).toContain('<w:r><w:rPr><w:sz w:val="40"/></w:rPr><w:t xml:space="preserve">Head')
    expect(cell).toContain('<w:r><w:t xml:space="preserve">Cell')
  })

  test('of a file without any styles say what Word takes for given', async () => {
    const bare = withParts(documentOf(words('Plain')), {
      [STYLES]: undefined,
      [RELS]: (xml) => xml.replace(/<Relationship [^>]*Target="styles\.xml"\/>/, ''),
      [TYPES]: (xml) => xml.replace(/<Override [^>]*styles\.xml"[^>]*>/, ''),
    })
    const file = await merged(first, bare)
    expect((await shownAs(file, 'Plain')).look).toMatchObject({ size: 12, after: 160, line: 276 })
    expect(await shownAs(file, 'Our text')).toEqual(await shownAs(first, 'Our text'))
  })
})

describe('the theme', () => {
  const THEME = 'word/theme/theme1.xml'
  const other = (file: Uint8Array) =>
    withParts(file, {
      [THEME]: (xml) =>
        xml
          .replace('4472C4', 'AA3300')
          .replaceAll('<a:latin typeface="맑은 고딕"/>', '<a:latin typeface="Georgia"/>'),
    })
  const LOOK =
    '<w:rFonts w:asciiTheme="minorHAnsi" w:hAnsiTheme="minorHAnsi"/><w:color w:val="4472C4" w:themeColor="accent1"/>'
  const shape = pictureOf(100).replace(
    /<\/pic:spPr>/,
    '<a:ln><a:solidFill><a:schemeClr val="accent1"><a:lumMod val="50000"/></a:schemeClr></a:solidFill></a:ln></pic:spPr>',
  )

  test('gives the second file its own fonts and colours', async () => {
    const second = other(documentOf(paragraph(run('Themed', LOOK)), paragraph(shape)))
    const file = await merged(first, second)
    const { look } = await shownAs(file, 'Themed')
    expect(look).toMatchObject({ font: 'Georgia', color: 'AA3300' })
    const [, theirs] = xmlOf(file, MAIN).split('Themed')
    expect(theirs).toMatch(/<a:ln><a:solidFill><a:srgbClr val="551A00"\/><\/a:solidFill>/)
    expect(xmlOf(file, THEME)).toBe(xmlOf(first, THEME))
  })

  test('leaves East Asian text the font of its language where it names none', async () => {
    const second = withParts(other(documentOf(words('한글'))), {
      [THEME]: (xml) => xml.replaceAll(/<a:ea typeface="[^"]*"\/>/g, '<a:ea typeface=""/>') + ' ',
      [SETTINGS]: (xml) => xml.replace(/<w:themeFontLang[^>]*>/, ''),
      [STYLES]: (xml) =>
        xml.replace(
          /<w:rFonts [^>]*>/,
          '<w:rFonts w:asciiTheme="minorHAnsi" w:hAnsiTheme="minorHAnsi" w:eastAsiaTheme="minorEastAsia" w:cstheme="minorBidi"/>',
        ),
    })
    const { eastAsia } = (await shownAs(second, '한글')).look
    expect(eastAsia).toBe('Malgun Gothic')
    expect((await shownAs(await merged(first, second), '한글')).look).toMatchObject({ eastAsia })
  })

  test('gives a chart that names no colour the colours of its file', async () => {
    const chart: Edit = {
      op: 'insert_chart',
      kind: 'bar',
      categories: ['A', 'B'],
      series: [{ name: 'S', values: [1, 2] }],
      afterBlockIndex: 0,
    }
    const second = other(await made(first, chart))
    const file = await merged(first, second)
    const [part] = Object.keys(unzipSync(file)).filter((name) =>
      /charts\/chart[^/]*\.xml$/.test(name),
    )
    expect(xmlOf(file, part!)).toMatch(
      /<c:ser>[\s\S]*?<c:spPr><a:solidFill><a:srgbClr val="AA3300"\/>/,
    )
  })

  test('gives each slice of a pie a colour of its own', async () => {
    const pie: Edit = {
      op: 'insert_chart',
      kind: 'pie',
      categories: ['A', 'B'],
      series: [{ name: 'S', values: [1, 2] }],
      afterBlockIndex: 0,
    }
    const usual = withParts(await made(first, pie), {
      'word/charts/chart1.xml': (xml) =>
        xml.replace('<c:varyColors val="1"/>', '').replace(/<c:dPt>[\s\S]*<\/c:dPt>/, ''),
    })
    const file = await merged(first, other(usual))
    const xml = xmlOf(file, 'word/charts/chart1.xml')
    const colours = all(xml, /<c:dPt>[\s\S]*?<a:srgbClr val="(\w+)"/g)
    expect(colours).toHaveLength(2)
    expect(new Set(colours).size).toBe(2)
  })

  test('gives a shape the line and the fill that it takes from the theme', async () => {
    const styledShape = (color: string) =>
      `<w:r><mc:AlternateContent><mc:Choice Requires="wps"><w:drawing><wp:inline><wp:extent cx="900000" cy="900000"/><wp:docPr id="9" name="Box"/><a:graphic><a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"><wps:wsp><wps:cNvSpPr/><wps:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="900000" cy="900000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></wps:spPr><wps:style>
        <a:lnRef idx="2">
          <a:schemeClr val="${color}"/>
        </a:lnRef><a:fillRef idx="1"><a:schemeClr val="${color}"/></a:fillRef><a:effectRef idx="0"><a:schemeClr val="${color}"/></a:effectRef><a:fontRef idx="minor"/></wps:style><wps:bodyPr/></wps:wsp></a:graphicData></a:graphic></wp:inline></w:drawing></mc:Choice></mc:AlternateContent></w:r>`
    const second = withParts(other(documentOf(paragraph(styledShape('accent1')), words('End'))), {
      [THEME]: (xml) =>
        xml.replace(
          /<a:lnStyleLst>[\s\S]*?<\/a:lnStyleLst>/,
          `<a:lnStyleLst>
            <a:ln w="1000"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln>
            <a:ln w="70000"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln>
          </a:lnStyleLst>`,
        ),
    })
    expect(xmlOf(await merged(first, second), MAIN)).toMatch(
      /<a:solidFill>\s*<a:srgbClr val="AA3300"\/><\/a:solidFill><a:ln w="70000"><a:solidFill><a:srgbClr val="AA3300"\/>/,
    )
  })
})

describe('lists', () => {
  const level = (style = '') =>
    `<w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/>${style}<w:lvlText w:val="%1."/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="720" w:hanging="360"/></w:pPr></w:lvl>`
  const numbering = (content: string) =>
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">${content}</w:numbering>`
  const withLists = (content: string, ...blocks: string[]) =>
    withParts(documentOf(...blocks), {
      'word/numbering.xml': numbering(content),
      [TYPES]: typed(['/word/numbering.xml', `${WORD}.numbering+xml`]),
      [RELS]: linked(['rIdLists', 'numbering', 'numbering.xml']),
    })
  const item = (text: string, list = 1) =>
    paragraph(run(text), `<w:numPr><w:ilvl w:val="0"/><w:numId w:val="${list}"/></w:numPr>`)
  const LIST = `<w:abstractNum w:abstractNumId="0"><w:nsid w:val="1A2B3C4D"/>${level()}</w:abstractNum>`
  const listsOf = async (file: Uint8Array) =>
    (await contentOf(file)).blocks.flatMap(({ text, list }) => (list ? [{ text, ...list }] : []))

  test('of the second file begin again, with the numbers that they had', async () => {
    const restart =
      '<w:num w:numId="2"><w:abstractNumId w:val="0"/><w:lvlOverride w:ilvl="0"><w:startOverride w:val="5"/></w:lvlOverride></w:num>'
    const lists = `${LIST}<w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>${restart}`
    const one = withLists(lists, item('a'), item('b'))
    const two = withLists(lists, item('c'), item('d'), item('e', 2))
    const file = await merged(one, two)
    const xml = xmlOf(file, 'word/numbering.xml')
    expect(all(xmlOf(file, MAIN), /<w:numId w:val="(\d+)"/g)).toEqual(['1', '1', '3', '3', '4'])
    expect(all(xml, /<w:abstractNum w:abstractNumId="(\d+)"/g)).toEqual(['0', '1'])
    expect(new Set(all(xml, /<w:nsid w:val="(\w+)"/g)).size).toBe(2)
    expect(xml).toMatch(
      /<w:num w:numId="4"><w:abstractNumId w:val="1"\/><w:lvlOverride w:ilvl="0"><w:startOverride w:val="5"\/>/,
    )
    expect((await listsOf(file)).slice(2)).toEqual(await listsOf(two))
  })

  test('that a style makes come with the style', async () => {
    const bound = `<w:abstractNum w:abstractNumId="0">${level('<w:pStyle w:val="Heading1"/>')}</w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>`
    const second = withStyles(withLists(bound, styled('Heading1', 'Chapter')), [
      /(w:styleId="Heading1">[\s\S]*?<w:pPr>)/,
      '$1<w:numPr><w:numId w:val="1"/></w:numPr>',
    ])
    const file = await merged(
      withLists(`${LIST}<w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>`, item('a')),
      second,
    )
    expect(xmlOf(file, STYLES)).toMatch(
      /w:styleId="Heading1_2"[^>]*>(?:(?!<\/w:style>)[\s\S])*<w:numPr><w:numId w:val="2"\/>/,
    )
    expect(xmlOf(file, 'word/numbering.xml')).toContain('<w:pStyle w:val="Heading1_2"/>')
  })
})

describe('styles of lists', () => {
  test('of the same name keep their own list', async () => {
    const listed = (sign: string) =>
      withStyles(
        withParts(documentOf(words('a')), {
          'word/numbering.xml': `<w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:abstractNum w:abstractNumId="0"><w:styleLink w:val="Own"/><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="${sign}"/></w:lvl></w:abstractNum><w:abstractNum w:abstractNumId="1"><w:numStyleLink w:val="Own"/></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="1"/></w:num></w:numbering>`,
          [TYPES]: typed(['/word/numbering.xml', `${WORD}.numbering+xml`]),
          [RELS]: linked(['rIdLists', 'numbering', 'numbering.xml']),
          [MAIN]: (xml) =>
            xml.replace(
              '<w:p>',
              '<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr>',
            ),
        }),
        [
          '</w:styles>',
          '<w:style w:type="numbering" w:customStyle="1" w:styleId="Own"><w:name w:val="Own"/></w:style></w:styles>',
        ],
      )
    const xml = xmlOf(await merged(listed('o'), listed('x')), 'word/numbering.xml')
    expect(all(xml, /<w:styleLink w:val="(\w+)"/g)).toEqual(['Own', 'Own_2'])
    expect(all(xml, /<w:numStyleLink w:val="(\w+)"/g)).toEqual(['Own', 'Own_2'])
  })
})

describe('pages', () => {
  test('keep their size, margins, columns, line numbers and borders in every section', async () => {
    const setup =
      '<w:pgSz w:w="8391" w:h="11906"/><w:pgMar w:top="700" w:right="800" w:bottom="900" w:left="1000" w:header="300" w:footer="400" w:gutter="50"/>' +
      '<w:pgBorders w:offsetFrom="page"><w:top w:val="double" w:sz="12" w:space="24" w:color="FF0000"/></w:pgBorders><w:lnNumType w:countBy="5"/><w:pgNumType w:fmt="upperRoman" w:start="3"/><w:cols w:num="3" w:space="300"/><w:vAlign w:val="center"/>'
    const second = documentOf(
      paragraph(run('Three columns'), `<w:sectPr>${setup}</w:sectPr>`),
      words('Usual'),
    )
    const file = await merged(first, second)
    const { sections } = await contentOf(file)
    const alone = (await contentOf(second)).sections
    const shape = ({
      width,
      height,
      margins,
      columns,
      pageNumberStart,
      pageNumberFormat,
    }: (typeof sections)[number]) => ({
      width,
      height,
      margins,
      columns,
      pageNumberStart,
      pageNumberFormat,
    })
    expect(sections.map(shape)).toEqual([
      ...(await contentOf(first)).sections.map(shape),
      ...alone.map(shape),
    ])
    expect(sectionsIn(file)[1]).toContain(setup)
  })

  const HEADER = 'word/header1.xml'
  const named = (file: Uint8Array, text: string) =>
    withParts(file, {
      [HEADER]: (xml) => xml.replace(/<w:t[ >][\s\S]*<\/w:t>/, `<w:t>${text}</w:t>`),
    })
  const refers = '<w:headerReference w:type="default" r:id="rId5"/>'
  const plain = (...blocks: string[]) => documentOf(...blocks)
  const headed = (text: string, setup = '', more = '') =>
    named(
      documentOf(words(text), sheet(setup).replace('<w:sectPr>', `<w:sectPr>${refers}${more}`)),
      `Top of ${text}`,
    )
  const topsOf = async (file: Uint8Array) =>
    (await contentOf(file)).sections.map(({ header, headerFirst, headerEven }) => [
      header,
      headerFirst,
      headerEven,
    ])

  test('keep their headers', async () => {
    const file = await merged(headed('one'), headed('two'))
    expect(await topsOf(file)).toEqual([
      ['Top of one', null, null],
      ['Top of two', null, null],
    ])
  })

  test('without a header do not take that of the first file', async () => {
    const file = await merged(headed('one'), plain(words('two')))
    expect(await topsOf(file)).toEqual([
      ['Top of one', null, null],
      ['', null, null],
    ])
  })

  const more = (kind: string, text: string) => (file: Uint8Array) =>
    withParts(file, {
      [`word/header-${kind}.xml`]: xmlOf(file, HEADER).replace(
        /<w:t>[\s\S]*<\/w:t>/,
        `<w:t>${text}</w:t>`,
      ),
      [TYPES]: typed([`/word/header-${kind}.xml`, `${WORD}.header+xml`]),
      [RELS]: linked([`rId-${kind}`, 'header', `header-${kind}.xml`]),
      [MAIN]: (xml) =>
        xml.replace(refers, `${refers}<w:headerReference w:type="${kind}" r:id="rId-${kind}"/>`),
    })
  const oddAndEven = (file: Uint8Array) =>
    withParts(file, {
      [SETTINGS]: (xml) => xml.replace(/(<w:defaultTabStop)/, '<w:evenAndOddHeaders/>$1'),
    })

  test('keep another first page', async () => {
    const second = more('first', 'Cover')(headed('two', '<w:titlePg/>'))
    expect(await topsOf(await merged(headed('one'), second))).toEqual([
      ['Top of one', null, null],
      ['Top of two', 'Cover', null],
    ])
  })

  test('begin the numbers of notes where their file says, when each section does', async () => {
    const second = withParts(documentOf(words('a')), {
      [SETTINGS]: (xml) =>
        xml.replace(
          /(<w:settings\b[^>]*>)/,
          '$1<w:footnotePr><w:numStart w:val="5"/><w:numRestart w:val="eachSect"/></w:footnotePr>',
        ),
    })
    const [, theirs] = sectionsIn(await merged(first, second))
    expect(theirs).toContain(
      '<w:footnotePr><w:numStart w:val="5"/><w:numRestart w:val="eachSect"/></w:footnotePr>',
    )
  })

  test('do not take the first page of the first file when they get another one later', async () => {
    const file = await made(
      more('first', 'Cover')(headed('one', '<w:titlePg/>')),
      append(plain(words('two')), 'more'),
      { op: 'set_page_setup', section: { created: 'more', section: 0 }, titlePg: true },
    )
    expect((await topsOf(file))[1]!.filter(Boolean)).toEqual([])
  })

  test('keep a header in a table that tells the author', async () => {
    const cell = table([paragraph(run('By ') + field('AUTHOR', 'Ann'))])
    const second = withParts(headed('two'), {
      [HEADER]: (xml) => xml.replace(/<w:p[ >][\s\S]*<\/w:p>/, `${cell}${words('')}`),
    })
    const { hfParts } = await parseDocx(await merged(first, second))
    expect(Object.values(hfParts!).map(({ text }) => text.trim())).toContain('By Ann')
  })

  test('keep other even pages, and those of the first file stay as they were', async () => {
    const second = oddAndEven(more('even', 'Left')(headed('two')))
    const file = await merged(headed('one'), second)
    expect(await topsOf(file)).toEqual([
      ['Top of one', null, 'Top of one'],
      ['Top of two', null, 'Left'],
    ])
    expect(await topsOf(await merged(second, headed('one')))).toEqual([
      ['Top of two', null, 'Left'],
      ['Top of one', null, 'Top of one'],
    ])
  })

  test('keep their watermark', async () => {
    const second = await made(headed('two'), { op: 'set_watermark', text: 'DRAFT' })
    const file = await merged(headed('one'), second)
    const watermarks = Object.keys(unzipSync(file)).filter(
      (part) => /^word\/header/.test(part) && xmlOf(file, part).includes('string="DRAFT"'),
    )
    expect(watermarks).toHaveLength(1)
    expect(await topsOf(file)).toEqual([['Top of one', null, null], ...(await topsOf(second))])
  })
})

describe('what stands beside the text', () => {
  test('notes: the numbers go on from the first file', async () => {
    const note = (kind: string, blockIndex: number, text: string): Edit => ({
      op: `insert_${kind}`,
      blockIndex,
      text,
    })
    const second = await made(report, note('endnote', 3, 'Their endnote'))
    const one = await made(report, note('endnote', 2, 'Our endnote'))
    const file = await contentOf(await merged(one, second))
    const [ours, theirs] = [await contentOf(one), await contentOf(second)]
    const shape = ({ notes }: DocumentContent, block = 0, more = { footnote: 0, endnote: 0 }) =>
      notes.map((each) => ({
        kind: each.kind,
        number: each.number! + more[each.kind],
        text: each.text,
        block: each.block! + block,
      }))
    const sorted = (notes: ReturnType<typeof shape>) =>
      notes.toSorted((a, b) => (a.kind + a.number < b.kind + b.number ? -1 : 1))
    expect(sorted(shape(file))).toEqual(
      sorted([...shape(ours), ...shape(theirs, ours.blocks.length, { footnote: 2, endnote: 1 })]),
    )
    expect(new Set(file.notes.map(({ kind, id }) => `${kind} ${id}`)).size).toBe(6)
  })

  test('notes: they come when the first file has none', async () => {
    const { notes } = await contentOf(await merged(blank, report))
    expect(notes.map(({ text }) => text)).toEqual(
      (await contentOf(report)).notes.map(({ text }) => text),
    )
  })

  test('comments: with their answers, authors, and the text that they are about', async () => {
    const one = await made(reviewed, { op: 'resolve_comment', id: '2' })
    const file = await merged(one, reviewed)
    const content = await contentOf(file)
    const [ours, theirs] = [await contentOf(one), await contentOf(reviewed)]
    const there = theirs.comments.map(({ id, parentId, block, ...each }) => ({
      ...each,
      id: `${Number(id) + 3}`,
      ...(parentId !== undefined && { parentId: `${Number(parentId) + 3}` }),
      ...(block !== undefined && { block: block + ours.blocks.length }),
    }))
    expect(content.comments).toEqual([...ours.comments, ...there])
    expect(content.comments.map(({ done }) => done)).toEqual([
      false,
      false,
      true,
      false,
      false,
      false,
    ])
    const codes = all(xmlOf(file, 'word/comments.xml'), /w14:paraId="(\w+)"/g)
    expect(new Set(codes).size).toBe(6)
    expect(all(xmlOf(file, 'word/people.xml'), /<w15:person w15:author="([^"]+)"/g)).toHaveLength(2)
  })

  test('comments: also one about several paragraphs', async () => {
    const across = withParts(
      documentOf(
        paragraph('<w:commentRangeStart w:id="0"/>' + run('One')),
        paragraph(
          run('Two') + '<w:commentRangeEnd w:id="0"/><w:r><w:commentReference w:id="0"/></w:r>',
        ),
      ),
      {
        'word/comments.xml':
          '<w:comments xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:comment w:id="0" w:author="Ann"><w:p><w:r><w:t>Both</w:t></w:r></w:p></w:comment></w:comments>',
        [TYPES]: typed(['/word/comments.xml', `${WORD}.comments+xml`]),
        [RELS]: linked(['rIdComments', 'comments', 'comments.xml']),
      },
    )
    const { comments, blocks } = await contentOf(await merged(reviewed, across))
    expect(comments.at(-1)).toMatchObject({ author: 'Ann', text: 'Both' })
    expect(blocks.at(-2)!.text).toBe('One')
  })

  test('comments: they come when the first file has none', async () => {
    const { comments } = await contentOf(await merged(report, reviewed))
    expect(comments.map(({ text, parentId }) => [text, parentId])).toEqual(
      (await contentOf(reviewed)).comments.map(({ text, parentId }) => [text, parentId]),
    )
  })

  test('tracked changes: all of them, still to be taken or refused', async () => {
    const file = await merged(reviewed, reviewed)
    const [content, alone] = [await contentOf(file), await contentOf(reviewed)]
    const shape = ({ revisions }: DocumentContent) =>
      revisions.map(({ type, author, text }) => [type, author, text])
    expect(alone.revisions.length).toBeGreaterThan(3)
    expect(shape(content)).toEqual([...shape(alone), ...shape(alone)])
    const accept: Edit = { op: 'accept_changes', all: true }
    expect(textsOf(await contentOf(await made(file, accept)))).toEqual(
      Array(2)
        .fill(textsOf(await contentOf(await made(reviewed, accept))))
        .flat(),
    )
  })
})

describe('what is drawn', () => {
  const picturesIn = async (file: Uint8Array) => {
    const parts = unzipSync(file)
    const targets = new Map(
      [...xmlOf(file, RELS).matchAll(/<Relationship\b[^>]*>/g)].map(([link]) => [
        /\sId="([^"]+)"/.exec(link)![1]!,
        /\sTarget="([^"]+)"/.exec(link)![1]!,
      ]),
    )
    return all(xmlOf(file, MAIN), /<a:blip r:embed="([^"]+)"/g).map((id) =>
      Buffer.from(parts[`word/${targets.get(id)}`]!).toString('base64'),
    )
  }

  test('pictures', async () => {
    const other = await made(report, { op: 'insert_image', url: PIXEL, afterBlockIndex: 4 })
    const file = await merged(report, other)
    expect(await picturesIn(file)).toEqual([
      ...(await picturesIn(report)),
      ...(await picturesIn(other)),
    ])
    const ids = all(xmlOf(file, MAIN), /<wp:docPr\b[^>]*?\sid="(\d+)"/g)
    expect(new Set(ids).size).toBe(ids.length)
  })

  test('text boxes, shapes and equations', async () => {
    const equation =
      '<m:oMath xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math"><m:f><m:num><m:r><m:t>a</m:t></m:r></m:num><m:den><m:r><m:t>b</m:t></m:r></m:den></m:f></m:oMath>'
    const box: Edit = {
      op: 'insert_text_box',
      text: 'In the box',
      width: '5cm',
      height: '2cm',
      x: '1cm',
      y: '1cm',
      fill: '#FFFF00',
      afterBlockIndex: 0,
    }
    const second = await made(documentOf(words('Sum'), paragraph(equation)), box)
    const xml = xmlOf(await merged(await made(first, box), second), MAIN)
    expect(all(xml, /(In the box)/g)).toHaveLength(
      all(xmlOf(second, MAIN), /(In the box)/g).length * 2,
    )
    expect(xml).toMatch(/<m:f><m:num><m:r><m:t>a<\/m:t>/)
  })

  const chart: Edit = {
    op: 'insert_chart',
    kind: 'bar',
    title: 'Sales',
    categories: ['A', 'B'],
    series: [{ name: 'S', values: [1, 2] }],
    afterBlockIndex: 0,
  }

  test('charts, with their numbers and their workbook', async () => {
    const one = await made(first, chart)
    const two = await made(first, {
      ...chart,
      title: 'Costs',
      series: [{ name: 'C', values: [7, 8] }],
    })
    const file = await merged(one, two)
    const { blocks } = await contentOf(file)
    expect(
      blocks.flatMap(({ chart }) => (chart ? [[chart.title, chart.series[0]!.values]] : [])),
    ).toEqual([
      ['Sales', [1, 2]],
      ['Costs', [7, 8]],
    ])
    const [ours, theirs, both] = [one, two, file].map((each) => unzipSync(each))
    const books = (parts: typeof both) =>
      Object.entries(parts!).flatMap(([name, bytes]) =>
        /\.xlsx$/.test(name) ? [Buffer.from(bytes).toString('base64')] : [],
      )
    expect(books(both).toSorted()).toEqual([...books(ours), ...books(theirs)].toSorted())
    const later = { op: 'edit_chart', blockIndex: 4, series: [{ index: 0, values: [9, 9] }] }
    expect((await contentOf(await made(file, later))).blocks[4]).toMatchObject({
      chart: { series: [{ values: [9, 9] }] },
    })
  })

  const DIAGRAM = 'application/vnd.openxmlformats-officedocument.drawingml.diagram'
  const names =
    'xmlns:dgm="http://schemas.openxmlformats.org/drawingml/2006/diagram" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"'
  const pieces = ['Data', 'Layout', 'Style', 'Colors'] as const
  const withDiagram = (text: string) =>
    withParts(
      documentOf(
        words(text),
        paragraph(
          `<w:r><w:drawing><wp:inline><wp:extent cx="3000000" cy="2000000"/><wp:docPr id="5" name="Diagram"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/diagram"><dgm:relIds xmlns:dgm="http://schemas.openxmlformats.org/drawingml/2006/diagram" r:dm="rIdData" r:lo="rIdLayout" r:qs="rIdStyle" r:cs="rIdColors"/></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`,
        ),
      ),
      {
        'word/diagrams/data1.xml': `<dgm:dataModel ${names}><dgm:ptLst><dgm:pt modelId="1"><dgm:t><a:bodyPr/><a:p><a:r><a:t>${text}</a:t></a:r></a:p></dgm:t></dgm:pt></dgm:ptLst><dgm:extLst><a:ext uri="http://schemas.microsoft.com/office/drawing/2008/diagram"><dsp:dataModelExt xmlns:dsp="http://schemas.microsoft.com/office/drawing/2008/diagram" relId="rIdDrawing" minVer="1"/></a:ext></dgm:extLst></dgm:dataModel>`,
        'word/diagrams/layout1.xml': `<dgm:layoutDef ${names}/>`,
        'word/diagrams/quickStyle1.xml': `<dgm:styleDef ${names}/>`,
        'word/diagrams/colors1.xml': `<dgm:colorsDef ${names}/>`,
        'word/diagrams/drawing1.xml': `<dsp:drawing xmlns:dsp="http://schemas.microsoft.com/office/drawing/2008/diagram"><!--${text}--></dsp:drawing>`,
        [TYPES]: typed(
          ['/word/diagrams/data1.xml', `${DIAGRAM}Data+xml`],
          ['/word/diagrams/layout1.xml', `${DIAGRAM}Layout+xml`],
          ['/word/diagrams/quickStyle1.xml', `${DIAGRAM}Style+xml`],
          ['/word/diagrams/colors1.xml', `${DIAGRAM}Colors+xml`],
          ['/word/diagrams/drawing1.xml', 'application/vnd.ms-office.drawingml.diagramDrawing+xml'],
        ),
        [RELS]: linked(
          ...pieces.map((piece): [string, string, string] => [
            `rId${piece}`,
            piece === 'Style' ? 'diagramQuickStyle' : `diagram${piece}`,
            `diagrams/${piece === 'Style' ? 'quickStyle' : piece.toLowerCase()}1.xml`,
          ]),
          [
            'rIdDrawing',
            'http://schemas.microsoft.com/office/2007/relationships/diagramDrawing',
            'diagrams/drawing1.xml',
          ],
        ),
      },
    )
  const linkedFrom = (file: Uint8Array, id: string) =>
    new RegExp(`<Relationship\\b(?=[^>]*\\sId="${id}")[^>]*?\\sTarget="([^"]+)"`).exec(
      xmlOf(file, RELS),
    )![1]!

  test('diagrams, each with the drawing that it had', async () => {
    const file = await merged(withDiagram('Ours'), withDiagram('Theirs'))
    for (const [at, text] of ['Ours', 'Theirs'].entries()) {
      const id = all(xmlOf(file, MAIN), /<dgm:relIds\b[^>]*?\sr:dm="([^"]+)"/g)[at]!
      const data = xmlOf(file, `word/${linkedFrom(file, id)}`)
      expect(data).toContain(`<a:t>${text}</a:t>`)
      const drawing = linkedFrom(file, /relId="([^"]+)"/.exec(data)![1]!)
      expect(xmlOf(file, `word/${drawing}`)).toContain(text)
    }
  })

  test('embedded objects, with the file in them', async () => {
    const withObject = (inside: string) =>
      withParts(
        documentOf(
          paragraph(
            '<w:r><w:object><v:shape id="_x0000_i1025" style="width:50pt;height:50pt"><v:imagedata r:id="rIdImage1"/></v:shape><o:OLEObject Type="Embed" ProgID="Excel.Sheet.12" ShapeID="_x0000_i1025" DrawAspect="Content" ObjectID="_1" r:id="rIdObject"/><w:control w:name="Box" w:shapeid="_x0000_i1025"/></w:object></w:r>',
          ),
        ),
        {
          'word/embeddings/object1.bin': inside,
          [TYPES]: typed(['bin', 'application/vnd.openxmlformats-officedocument.oleObject']),
          [RELS]: linked(['rIdObject', 'oleObject', 'embeddings/object1.bin']),
        },
      )
    const file = await merged(withObject('ours'), withObject('theirs'))
    const ids = all(xmlOf(file, MAIN), /<o:OLEObject\b[^>]*?\sr:id="([^"]+)"/g)
    expect(ids.map((id) => xmlOf(file, `word/${linkedFrom(file, id)}`))).toEqual(['ours', 'theirs'])
    const shapes = all(xmlOf(file, MAIN), /<v:shape id="([^"]+)"/g)
    expect(new Set(shapes).size).toBe(2)
    expect(all(xmlOf(file, MAIN), /\sShapeID="([^"]+)"/g)).toEqual(shapes)
    expect(all(xmlOf(file, MAIN), /\sw:shapeid="([^"]+)"/g)).toEqual(shapes)
  })
})

describe('links and fields', () => {
  const mark = (name: string, content: string, id = 1) =>
    `<w:bookmarkStart w:id="${id}" w:name="${name}"/>${content}<w:bookmarkEnd w:id="${id}"/>`
  const codesOf = (file: Uint8Array) =>
    all(xmlOf(file, MAIN), /<w:instrText[^>]*>([^<]*)</g).map((code) => code.trim())

  test('a bookmark whose name is taken gets a number, and what leads to it follows', async () => {
    const file = documentOf(
      paragraph(mark('place', run('Here'))),
      paragraph(field('REF place \\h', 'Here') + field('PAGEREF place', '1')),
      paragraph(`<w:hyperlink w:anchor="place">${run('jump')}</w:hyperlink>`),
      paragraph(mark('free', run('There'), 2) + field('REF free', 'There')),
    )
    const other = documentOf(paragraph(mark('Place', run('One'))))
    const xml = xmlOf(await merged(other, file), MAIN)
    expect(all(xml, /<w:bookmarkStart\b[^>]*?\sw:name="([^"]+)"/g)).toEqual([
      'Place',
      'place_2',
      'free',
    ])
    expect(all(xml, /<w:bookmarkStart w:id="(\d+)"/g)).toEqual(
      all(xml, /<w:bookmarkEnd w:id="(\d+)"/g),
    )
    expect(codesOf(await merged(other, file))).toEqual([
      'REF place_2 \\h',
      'PAGEREF place_2',
      'REF free',
    ])
    expect(xml).toContain('<w:hyperlink w:anchor="place_2">')
  })

  test('the name of a bookmark is looked for only where a field can name one', async () => {
    const file = documentOf(
      paragraph(mark('Summary', run('Here'))),
      paragraph(`<w:hyperlink w:anchor="summary">${run('jump')}</w:hyperlink>`),
      paragraph(field('ref summary \\h', 'Here')),
      paragraph(field('summary', 'Here')),
      paragraph(field('STYLEREF "Summary"', 'Head')),
      paragraph(field('HYPERLINK \\l "Summary" \\o "Summary"', 'jump')),
      paragraph(field('HYPERLINK "" \\l "Summary"', 'jump')),
      paragraph(field('HYPERLINK "https://example.com" \\l "Summary"', 'web')),
      paragraph(`<w:hyperlink r:id="rIdWeb" w:anchor="Summary">${run('web')}</w:hyperlink>`),
    )
    const second = withParts(file, {
      [RELS]: before(
        '</Relationships>',
        '<Relationship Id="rIdWeb" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="https://example.com" TargetMode="External"/>',
      ),
    })
    const other = documentOf(paragraph(mark('Summary', run('One'))))
    const xml = xmlOf(await merged(other, second), MAIN)
    expect(all(xml, /<w:instrText[^>]*>([^<]*)</g).map((code) => code.trim())).toEqual([
      'ref Summary_2 \\h',
      'Summary_2',
      'STYLEREF "Summary"',
      'HYPERLINK \\l "Summary_2" \\o "Summary"',
      'HYPERLINK "" \\l "Summary_2"',
      'HYPERLINK "https://example.com" \\l "Summary"',
    ])
    expect(xml).toContain('w:anchor="Summary">')
    expect(xml).toContain('<w:hyperlink w:anchor="Summary_2">')
  })

  test('a link to the web leads where it led', async () => {
    const withLink = (address: string) =>
      withParts(documentOf(paragraph(`<w:hyperlink r:id="rIdWeb">${run('web')}</w:hyperlink>`)), {
        [RELS]: before(
          '</Relationships>',
          `<Relationship Id="rIdWeb" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="${address}" TargetMode="External"/>`,
        ),
      })
    const file = await merged(
      withLink('https://example.com/ours'),
      withLink('https://example.com/theirs'),
    )
    const ids = all(xmlOf(file, MAIN), /<w:hyperlink r:id="([^"]+)"/g)
    expect(
      ids.map(
        (id) =>
          new RegExp(`Id="${id}"[^>]*Target="([^"]+)" TargetMode="External"`).exec(
            xmlOf(file, RELS),
          )?.[1],
      ),
    ).toEqual(['https://example.com/ours', 'https://example.com/theirs'])
  })

  test('a table of contents keeps to its own file, and figures begin at 1', async () => {
    const figure = (number: number) =>
      paragraph(run('Figure ') + field('SEQ Figure \\* ARABIC', `${number}`))
    const file = documentOf(
      paragraph(field('TOC \\o "1-3" \\h', 'Old')),
      styled('Heading1', 'Head'),
      figure(1),
      figure(2),
    )
    const both = await merged(file, file)
    expect(codesOf(both)).toEqual([
      'TOC \\o "1-3" \\h',
      'SEQ Figure \\* ARABIC',
      'SEQ Figure \\* ARABIC',
      'TOC \\o "1-3" \\h \\b _Appended',
      'SEQ Figure \\* ARABIC \\r 1',
      'SEQ Figure \\* ARABIC',
    ])
    const [, theirs] = xmlOf(both, MAIN).split('w:name="_Appended"')
    expect(theirs).toContain('Head')
    const spaced = documentOf(
      styled('Heading1', 'Head').replace('<w:pPr>', '\n  <w:pPr>'),
      paragraph(field('TOC', 'Old')),
    )
    expect(xmlOf(await merged(first, spaced), MAIN)).toMatch(
      /<w:p><w:pPr>(?:(?!<w:p>).)*w:name="_Appended"/,
    )
  })

  test('a table of contents finds the headings whose style has another name now', async () => {
    const second = withStyles(
      documentOf(paragraph(field('TOC \\o "1-2"', 'Old')), styled('Heading1', 'Head')),
      [/(w:styleId="Heading1">[\s\S]*?<w:sz w:val=")\d+/, '$160'],
    )
    expect(codesOf(await merged(first, second))).toEqual([
      'TOC \\o "1-2" \\t "Heading 1 (2),1" \\b _Appended',
    ])
  })

  test('a field finds a style by its id, and by a name with a sign in it', async () => {
    const withTopic = (size: number, ...blocks: string[]) =>
      withStyles(documentOf(...blocks), [
        '</w:styles>',
        `<w:style w:type="paragraph" w:customStyle="1" w:styleId="QA"><w:name w:val="Q&amp;A"/><w:rPr><w:sz w:val="${size}"/></w:rPr></w:style></w:styles>`,
      ])
    const second = withTopic(
      40,
      styled('QA', 'Topic'),
      paragraph(field('STYLEREF "Q&amp;A"', 'Topic')),
      paragraph(field('STYLEREF QA', 'Topic')),
    )
    expect(codesOf(await merged(withTopic(20, words('Ours')), second))).toEqual([
      'STYLEREF "Q&amp;A (2)"',
      'STYLEREF "Q&amp;A (2)"',
    ])
  })

  test('a field about its file becomes the text that it showed', async () => {
    const file = documentOf(
      paragraph(
        run('By ') +
          field('AUTHOR', 'Ann') +
          run(', ') +
          field('DOCPROPERTY Round', '2').replace(
            ' DOCPROPERTY',
            ' DOC</w:instrText><w:instrText>PROPERTY',
          ),
      ),
      paragraph(`<w:fldSimple w:instr=" TITLE ">${run('Their title')}</w:fldSimple>`),
      paragraph(field('PAGE', '4')),
    )
    const both = await merged(file, file)
    const content = await contentOf(both)
    expect(textsOf(content).slice(3)).toEqual(['By Ann, 2', 'Their title', '4'])
    expect(content.fields.filter(({ block }) => block >= 3).map(({ type }) => type)).toEqual([
      'PAGE',
    ])
  })

  test('a citation keeps its text, because its sources stay behind', async () => {
    const cited = documentOf(
      paragraph(run('As ') + field('CITATION Smi20 \\l 1033', '(Smith)')),
      paragraph(field('BIBLIOGRAPHY', 'Smith, 2020')),
    )
    const file = await contentOf(await merged(first, cited))
    expect(textsOf(file).slice(2)).toEqual(['As (Smith)', 'Smith, 2020'])
    expect(file.fields).toEqual([])
    const [begin, end] = field('BIBLIOGRAPHY', 'Smith|Jones').split('|') as [string, string]
    const long = documentOf(
      paragraph(`${begin}</w:t></w:r>`),
      words('Brown'),
      paragraph(`<w:r><w:t>${end}`),
    )
    const both = await contentOf(await merged(first, long))
    expect(textsOf(both).slice(2)).toEqual(['Smith', 'Brown', 'Jones'])
    expect(both.fields).toEqual([])
  })

  test('a field about its file inside another field refuses the file', async () => {
    const [start, end] = field('IF | = "Draft" "yes" "no"', 'yes').split('|') as [string, string]
    const nested = `${start}</w:instrText></w:r>${field('DOCPROPERTY Status', 'Draft')}<w:r><w:instrText xml:space="preserve">${end}`
    expect(await edit(first, [append(documentOf(paragraph(nested)))])).toMatchObject({
      status: 'unsupported',
      edit: 0,
      reason: expect.stringContaining('stands inside another field'),
    })
  })

  test('a control keeps its text and lets go of the data of its file', async () => {
    const bound = control('title', words('Their title')).replace(
      '</w:sdtPr>',
      '<w:dataBinding w:prefixMappings="" w:xpath="/title" w:storeItemID="{6C3C8BC8-F283-45AE-878A-BAB7291924A1}"/><w:text/></w:sdtPr>',
    )
    const file = documentOf(bound, words('End'))
    const both = await merged(file, file)
    const { blocks } = await contentOf(both)
    expect(blocks[2]).toMatchObject({ text: 'Their title', controls: [{ tag: 'title' }] })
    expect(all(xmlOf(both, MAIN), /(<w:dataBinding)/g)).toHaveLength(1)
    const ids = all(xmlOf(both, MAIN), /<w:sdtPr>[\s\S]*?<w:id w:val="(-?\d+)"/g)
    expect(new Set(ids).size).toBe(2)
  })
})

describe('text from a web page', () => {
  const WEB = 'word/webSettings.xml'
  const division = (id: number, left: number) =>
    `<w:div w:id="${id}"><w:bodyDiv w:val="1"/><w:marLeft w:val="${left}"/><w:marRight w:val="0"/><w:marTop w:val="0"/><w:marBottom w:val="0"/></w:div>`
  const fromWeb = (text: string, ...divisions: string[]) =>
    withParts(documentOf(paragraph(run(text), '<w:divId w:val="7"/>')), {
      [WEB]: `<w:webSettings xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:divs>${divisions.join('')}</w:divs><w:optimizeForBrowser/></w:webSettings>`,
      [TYPES]: typed([`/${WEB}`, `${WORD}.webSettings+xml`]),
      [RELS]: linked(['rIdWebSettings', 'webSettings', 'webSettings.xml']),
    })
  const divisionsIn = (file: Uint8Array) => all(xmlOf(file, WEB), /(<w:div\s[\s\S]*?<\/w:div>)/g)

  test('keeps the margins of its division', async () => {
    const second = fromWeb('Theirs', division(7, 720), division(8, 0))
    const file = await merged(first, second)
    expect(divisionsIn(file)).toEqual([division(7, 720)])
    expect(xmlOf(file, MAIN)).toContain('<w:divId w:val="7"/>')
    const others = await merged(fromWeb('Ours', division(9, 100)), second)
    expect(divisionsIn(others)).toEqual([division(9, 100), division(7, 720)])
    expect(divisionsIn(await merged(second, second))).toEqual(divisionsIn(second))
  })

  test('refuses the file when the first has another division of its number', async () => {
    expect(
      await edit(fromWeb('Ours', division(7, 0)), [append(fromWeb('Theirs', division(7, 720)))]),
    ).toMatchObject({
      status: 'unsupported',
      edit: 0,
      reason: expect.stringContaining('part of a web page'),
    })
  })
})

describe('embedded fonts', () => {
  const withFont = (text: string, letters: string, name = 'Ours', look = '') =>
    withParts(
      documentOf(
        paragraph(
          run(text, `<w:rFonts w:ascii="${name}" w:hAnsi="${name}" w:eastAsia="${name}"/>${look}`),
        ),
      ),
      {
        'word/fontTable.xml': `<w:fonts xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><w:font w:name="${name}"><w:embedRegular r:id="rId1" w:fontKey="{00000000-0000-0000-0000-000000000000}"/></w:font></w:fonts>`,
        'word/fonts/font1.odttf': new Uint8Array(fontWith(letters)),
        'word/_rels/fontTable.xml.rels': `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/font" Target="fonts/font1.odttf"/></Relationships>`,
        [TYPES]: typed(
          ['odttf', 'application/vnd.openxmlformats-officedocument.obfuscatedFont'],
          ['/word/fontTable.xml', `${WORD}.fontTable+xml`],
        ),
        [RELS]: linked(['rIdFonts', 'fontTable', 'fontTable.xml']),
        [SETTINGS]: (xml) => xml.replace('<w:zoom w:percent="100"/>', '$&<w:embedTrueTypeFonts/>'),
      },
    )
  const filesOf = (file: Uint8Array) => {
    const parts = unzipSync(file)
    return Object.keys(parts)
      .filter((name) => name.endsWith('.odttf'))
      .map((name) => Buffer.from(parts[name]!).toString('base64'))
  }

  test('come along', async () => {
    const second = withFont('abc', 'abc')
    const file = await merged(first, second)
    expect(filesOf(file)).toEqual(filesOf(second))
    expect(xmlOf(file, SETTINGS)).toContain('<w:embedTrueTypeFonts/>')
  })

  test('of two names are both there, and the same one is there once', async () => {
    const one = withFont('abc', 'abc')
    expect(filesOf(await merged(one, withFont('abc', 'abc', 'Theirs')))).toHaveLength(2)
    expect(filesOf(await merged(one, one))).toEqual(filesOf(one))
  })

  test('come along to a table of fonts that knows no links', async () => {
    const plain = withParts(first, {
      'word/fontTable.xml':
        '<w:fonts xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:font w:name="Batang"/></w:fonts>',
      [TYPES]: typed(['/word/fontTable.xml', `${WORD}.fontTable+xml`]),
      [RELS]: linked(['rIdFonts', 'fontTable', 'fontTable.xml']),
      [SETTINGS]: (xml) =>
        xml.replace('<w:zoom w:percent="100"/>', '$&<w:embedTrueTypeFonts w:val="0"/>'),
    })
    const file = await merged(plain, withFont('a&amp;c', 'a&c'))
    expect(xmlOf(file, 'word/fontTable.xml')).toMatch(/<w:fonts [^>]*xmlns:r=/)
    expect(xmlOf(file, SETTINGS)).toContain('<w:embedTrueTypeFonts/>')
    const more = withFont('a&amp;c', 'amp;&c')
    expect(filesOf(await merged(withFont('a&amp;c', 'a&c'), more))).toHaveLength(1)
  })

  test.each([
    ['', ''],
    [' in bold', '<w:b/>'],
  ])('refuse the file when neither has the letters of both%s', async (_, look) => {
    const [ours, theirs] = [
      withFont('abc', 'abc', 'Ours', look),
      withFont('xyz', 'xyz', 'Ours', look),
    ]
    expect(await edit(ours, [append(theirs)])).toMatchObject({
      status: 'unsupported',
      edit: 0,
      reason: expect.stringMatching(/cannot be appended: .*font "Ours"/),
    })
  })
})

describe('what a file has once', () => {
  test('stays that of the first file', async () => {
    const settings = (tab: number, more: string) => (xml: string) =>
      xml.replace(/<w:defaultTabStop w:val="\d+"\/>/, `${more}<w:defaultTabStop w:val="${tab}"/>`)
    const second = withParts(
      await made(first, { op: 'set_properties', core: { title: 'Theirs' } }),
      {
        [SETTINGS]: settings(
          300,
          '<w:mailMerge><w:mainDocumentType w:val="formLetters"/><w:dataType w:val="textFile"/></w:mailMerge><w:documentProtection w:edit="readOnly" w:enforcement="1"/>',
        ),
      },
    )
    const file = await merged(first, second)
    for (const part of [SETTINGS, 'docProps/core.xml', 'docProps/app.xml'])
      expect(xmlOf(file, part)).toBe(xmlOf(first, part))
  })

  test('is not taken for changed when its last pages had another setup', async () => {
    const changed = documentOf(
      words('Hello'),
      sheet(
        '<w:sectPrChange w:id="1" w:author="Ann" w:date="2026-01-01T00:00:00Z"><w:sectPr><w:pgSz w:w="12240" w:h="15840"/></w:sectPr></w:sectPrChange>',
      ),
    )
    expect(sectionsIn(await merged(changed, first))[0]).toContain('<w:sectPrChange')
  })

  test('and nothing else of the first file changes', async () => {
    for (const second of [report, reviewed, sample('long-text.docx')])
      await expectTheRestAsItWas(reviewed, await edit(reviewed, [append(second)]))
  })
})
