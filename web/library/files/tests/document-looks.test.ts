// @vitest-environment jsdom
import { describe, expect, test } from 'vitest'
import { docStyleCss } from '../../../../apps/docs/src/renderer/doc-style-css'
import { inheritedAsciiFamily } from '../../../../apps/docs/src/renderer/text-layout/run-faces'
import { parseDocx } from '@genoffice/docx-engine'
import { buildDocx } from '../../../../packages/docx-engine/tests/helpers/build-docx'

/** jsdom has none, and the style sheet of a document needs it. */
;(globalThis as { CSS?: unknown }).CSS ??= { escape: (name: string) => name }

const NORMAL =
  '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>'
const styles = (paragraph: string, more = '') =>
  '<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:docDefaults>' +
  '<w:rPrDefault><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:eastAsia="Malgun Gothic"/></w:rPr></w:rPrDefault>' +
  `<w:pPrDefault><w:pPr>${paragraph}</w:pPr></w:pPrDefault></w:docDefaults>${NORMAL}${more}</w:styles>`

const text = (words: string, pPr = '') =>
  `<w:p><w:pPr>${pPr}</w:pPr><w:r><w:t>${words}</w:t></w:r></w:p>`

describe('a style that names only a font for East Asian text', () => {
  const batang =
    '<w:style w:type="paragraph" w:styleId="Ea"><w:name w:val="Ea"/><w:basedOn w:val="Normal"/>' +
    '<w:rPr><w:rFonts w:eastAsia="Batang"/></w:rPr></w:style>'
  const open = async () => {
    const styled = text('Latin', '<w:pStyle w:val="Ea"/>')
    return parseDocx(
      await buildDocx({ bodyXml: styled, headerXml: styled, stylesXml: styles('', batang) }),
    )
  }

  test('leaves Latin text of a header in the font of the defaults', async () => {
    const { headerParas } = await open()
    const [run] = headerParas![0]!.runs
    expect(run!.effective!.fonts).toMatchObject({ ascii: 'Arial', eastAsia: 'Batang' })
  })

  test('leaves the width and the height of Latin text to that font', async () => {
    const { styles, docDefaults } = await open()
    expect(inheritedAsciiFamily('Ea', { styles, docDefaults } as never)).toBe('Arial')
  })
})

describe('the changes of a fixed color are drawn', () => {
  const shape = (color: string) =>
    '<w:p><w:r><w:drawing><wp:inline><wp:extent cx="914400" cy="457200"/><wp:docPr id="1" name="S"/>' +
    '<a:graphic><a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingShape">' +
    '<wps:wsp xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"><wps:cNvSpPr/>' +
    '<wps:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="914400" cy="457200"/></a:xfrm>' +
    `<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:solidFill>${color}</a:solidFill></wps:spPr>` +
    '<wps:bodyPr/></wps:wsp></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>'
  const fillOf = async (color: string) => {
    const { blocks } = await parseDocx(await buildDocx({ bodyXml: shape(color) }))
    return blocks.flatMap(({ textboxes }) => textboxes ?? [])[0]?.fill
  }

  test.each([
    ['', '336699'],
    ['<a:lumMod val="50000"/>', '1A334D'],
    ['<a:lumMod val="60000"/><a:lumOff val="40000"/>', '85A3C2'],
    ['<a:shade val="50000"/>', '1A334D'],
    ['<a:tint val="40000"/>', 'ADC2D6'],
    ['<a:alpha val="50000"/>', '336699'],
  ])('%s', async (change, drawn) => {
    expect(await fillOf(`<a:srgbClr val="336699">${change}</a:srgbClr>`)).toBe(drawn)
  })

  test('as those of the same color of the theme are', async () => {
    const change = '<a:lumMod val="60000"/><a:lumOff val="40000"/>'
    const fixed = await fillOf(`<a:srgbClr val="4472C4">${change}</a:srgbClr>`)
    expect(fixed).toBe(await fillOf(`<a:schemeClr val="accent1">${change}</a:schemeClr>`))
  })
})

describe('the defaults of a document give', () => {
  const open = async (paragraph: string, normal = '') => {
    const withNormal = styles(paragraph).replace(
      '<w:name w:val="Normal"/>',
      `<w:name w:val="Normal"/><w:pPr>${normal}</w:pPr>`,
    )
    return parseDocx(
      await buildDocx({
        bodyXml: text('a', '<w:keepNext/>') + text('b', '<w:jc w:val="left"/>'),
        stylesXml: withNormal,
      }),
    )
  }
  const pageOf = (parsed: Awaited<ReturnType<typeof open>>) =>
    /^\.doc-page, [^{]*\{[^}]*\}/m.exec(docStyleCss(parsed))![0]

  test.each([
    ['both', 'justify'],
    ['center', 'center'],
    ['end', 'right'],
  ])('the alignment %s to a paragraph that has none', async (jc, align) => {
    const parsed = await open(`<w:jc w:val="${jc}"/>`)
    const [a, b] = parsed.blocks.map(({ format }) => format)
    expect([a!.effective!.align, b!.effective!.align]).toEqual([align, 'left'])
    expect([a!.align, b!.align]).toEqual([undefined, 'left'])
    expect(pageOf(parsed)).toContain(`text-align:${align}`)
  })

  test.each([
    ['distribute', '', 'text-align:justify;text-align-last:justify'],
    ['right', '<w:bidi/>', 'text-align:left'],
    ['left', '<w:bidi/>', 'text-align:right'],
  ])('the alignment %s%s to the page', async (jc, more, css) => {
    expect(pageOf(await open(`${more}<w:jc w:val="${jc}"/>`))).toContain(css)
  })

  test('no alignment to a table whose style has one', async () => {
    const parsed = await parseDocx(
      await buildDocx({
        bodyXml: text('a'),
        stylesXml: styles(
          '<w:jc w:val="both"/>',
          '<w:style w:type="table" w:styleId="T"><w:name w:val="T"/><w:pPr><w:jc w:val="left"/></w:pPr></w:style>',
        ),
      }),
    )
    expect(docStyleCss(parsed)).toMatch(/td p[^{]*\{ text-align:left \}/)
  })

  test('nothing where the template of the program replaces them', async () => {
    const { docDefaults } = await parseDocx(
      await buildDocx({
        bodyXml: text('a'),
        stylesXml: styles('<w:jc w:val="both"/><w:autoSpaceDE w:val="0"/>'),
        extraParts: [
          {
            path: 'word/settings.xml',
            xml: '<w:settings xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:linkStyles/></w:settings>',
            contentType:
              'application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml',
          },
        ],
      }),
    )
    expect(docDefaults).not.toHaveProperty('align')
    expect(docDefaults).not.toHaveProperty('autoSpaceDE')
  })

  test('no alignment where the default style has one', async () => {
    const parsed = await open('<w:jc w:val="both"/>', '<w:jc w:val="left"/>')
    expect(parsed.blocks[0]!.format!.effective!.align).toBe('left')
    expect(pageOf(parsed)).not.toContain('text-align')
  })

  test('no space between Latin and East Asian letters when they switch it off', async () => {
    const off = await open('<w:autoSpaceDE w:val="0"/><w:autoSpaceDN w:val="0"/>')
    expect(off.blocks[0]!.format!.autoSpace).toBe(false)
    expect((await open('')).blocks[0]!.format?.autoSpace).toBeUndefined()
  })
})
