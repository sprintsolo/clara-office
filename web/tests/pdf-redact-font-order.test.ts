import { PDFDocument } from 'pdf-lib'
import { describe, expect, test } from 'vitest'
import { chainPdfium, loadPdfium, withDocument } from '../../apps/pdf/src/main/text-edit'
import { pdfOf, stream } from '../library/files/tests/pdfs'
import { redactForGood, type Area } from '../pdf/redact'
import { drawnIn } from '../pdf/redact/drawn-codes'
import { open } from '../pdf/redact/open'
import { pixelsOf } from '../pdf/redact/pixels'
import { readPages } from '../pdf/redact/shown-pages'
import { everythingIn, refusalOf, REFUSE } from './redacted-pdfs'
import { hex, kindsOf, showing, type Kind } from './sample-fonts'
import { cffOf, TAGGED, trueTypeOf, type1Of, type Letter } from './small-fonts'

const NAME = 'Harriet Blackwood'
const REST = 'Paid to you in May, for the work of a week and the print of a book.'
const ON_THE_NAME: Area = { page: 0, rect: [0, 190, 400, 220] }

const unique = (text: string) => [...new Set(text)]
/** Each letter has a width and a drawing that no other one has. */
const letterOf = (sign: string, code: number, name: string, unicode: number): Letter => {
  const own = sign.charCodeAt(0)
  const box = [20 + own, 3 * own, 100 + 2 * own, 150 + own] as const
  return { name, code, unicode, width: 300 + 3 * own, box: sign === ' ' ? [0, 0, 0, 0] : box }
}
const moved = ({ objects }: Kind, by: number) =>
  objects.map((object) =>
    typeof object === 'string'
      ? object.replace(/\b(10\d) 0 R/g, (_, number) => `${Number(number) + by} 0 R`)
      : object,
  )
const PRIVATE_USE = 0xe000
type Numbering = {
  first?: number
  firstInUnicode?: number
  nameOf?: (sign: string, index: number) => string
}
/** The letters have numbers in the order in which the text first uses them, as many programs give them. */
const inOrderOfUse = (
  text: string,
  {
    first = 1,
    firstInUnicode = PRIVATE_USE,
    nameOf = (_, index) => `g${index + 1}`,
  }: Numbering = {},
) =>
  unique(text).map((sign, index) =>
    letterOf(sign, first + index, nameOf(sign, index), firstInUnicode + index),
  )
const textsOf =
  (text: string, said = text, listed = text, unsaid?: number) =>
  (codes: readonly number[], digits: number) => {
    const lines = unique(listed).flatMap((sign) => {
      const letter = said.includes(sign) ? sign.charCodeAt(0) : unsaid
      const code = codes[unique(text).indexOf(sign)]!
      return letter === undefined ? [] : [`<${hex(code, digits)}> <${hex(letter, 4)}>`]
    })
    return stream(`/CIDInit /ProcSet findresource begin 12 dict begin begincmap
/CMapName /Letters def /CMapType 2 def
1 begincodespacerange <${hex(0, digits)}> <${'f'.repeat(digits)}> endcodespacerange
${lines.length} beginbfchar
${lines.join('\n')}
endbfchar endcmap end end`)
  }

type Letters = { kind: Kind; isInPage?: boolean; codeIn(sign: string): number }
const shown = ({ kind, codeIn }: Letters, text: string, y: number) =>
  showing([...text].map(codeIn), kind.codeOf, { size: 10, y })
const letterTo = (font: Letters, name: string) =>
  pdfOf(
    [
      {
        drawing: shown(font, name, 200) + shown(font, REST, 100),
        fonts: `/Letters ${font.isInPage ? font.kind.objects[0] : '100 0 R'}`,
      },
    ],
    font.kind.objects,
  )

const lowerHalfOf = (file: Uint8Array) =>
  chainPdfium(async () => {
    const pdfium = await loadPdfium()
    const page = await withDocument(pdfium, file, async (document) =>
      pixelsOf(pdfium, document, 0, 2),
    )
    return page.subarray(page.length / 2)
  })
const KEEP = { elsewhere: 'keep', unreadableFiles: 'keep' } as const
const redacted = async (file: Uint8Array) =>
  (await redactForGood(file, [ON_THE_NAME], REFUSE)).bytes

async function expectSameBelow(finished: Uint8Array, file: Uint8Array) {
  const before = await lowerHalfOf(file)
  expect(before.includes(0)).toBe(true)
  expect(Buffer.compare(await lowerHalfOf(finished), before)).toBe(0)
}

type FontOf = (text: string) => Letters
const kindNames = Object.keys(kindsOf(inOrderOfUse('ab'), textsOf('ab'))) as (keyof ReturnType<
  typeof kindsOf
>)[]
type Said = { said?: string; unsaid?: number; listed?: string }
const numbered =
  (
    name: (typeof kindNames)[number],
    { said, unsaid, listed, ...numbering }: Numbering & Said = {},
  ): FontOf =>
  (text) => {
    const letters = inOrderOfUse(text, numbering)
    const codeIn = (sign: string) => letters[unique(text).indexOf(sign)]!.code
    return { kind: kindsOf(letters, textsOf(text, said, listed, unsaid))[name], codeIn }
  }
type Change = [object: number, from: string | RegExp, to: string]
const changed =
  (fontOf: FontOf, ...changes: Change[]): FontOf =>
  (text) => {
    const { kind, ...font } = fontOf(text)
    const objects = kind.objects.map((object, index) =>
      changes
        .filter(([at]) => at === index)
        .reduce((now: string | Buffer, [, from, to]) => String(now).replace(from, to), object),
    )
    return { ...font, kind: { ...kind, objects } }
  }
const inPage =
  (fontOf: FontOf): FontOf =>
  (text) => ({ ...fontOf(text), isInPage: true })
const FOR_LETTERS: Change = [1, '/Flags 4', '/Flags 32']
const WITHOUT_TEXTS: Change = [0, '/ToUnicode 102 0 R', '']

const SIGNS = new Map([
  [' ', 'space'],
  [',', 'comma'],
  ['.', 'period'],
])
const nameOf = (sign: string) => SIGNS.get(sign) ?? sign
/** The codes are those of everybody, and only the glyphs in the program have numbers in the order of use. */
const withCodesOfWindows =
  (file: string, programOf: (letters: readonly Letter[]) => Buffer, subtype = 'Type1'): FontOf =>
  (text) => {
    const letters = unique(text).map((sign) => {
      const code = sign.charCodeAt(0)
      return letterOf(sign, code, nameOf(sign), code)
    })
    const [font, descriptor, texts] = kindsOf(letters, textsOf(text))['a CFF font'].objects
    return {
      codeIn: (sign) => sign.charCodeAt(0),
      kind: {
        objects: [
          String(font)
            .replace('/Subtype /Type1', `/Subtype /${subtype}`)
            .replace('/FontDescriptor', '/Encoding /WinAnsiEncoding /FontDescriptor'),
          String(descriptor).replace('FontFile3', file),
          texts!,
          programOf(letters),
        ],
      },
    }
  }

const withMapOfCodes: FontOf = (text) => {
  const { kind, codeIn } = numbered('a TrueType font for glyphs by number')(text)
  const [font, ...others] = kind.objects
  const map = stream(`/CIDInit /ProcSet findresource begin 12 dict begin begincmap
/CMapName /Codes def /CMapType 1 def
1 begincodespacerange <0000> <ffff> endcodespacerange
1 begincidrange <0000> <ffff> 0 endcidrange
endcmap end end`)
  const own = String(font).replace(
    '/Encoding /Identity-H',
    `/Encoding ${100 + kind.objects.length} 0 R`,
  )
  return { codeIn, kind: { ...kind, objects: [own, ...others, map] } }
}
const halfOf = (text: string) => Math.floor(text.length / 2)

const FONTS: Record<string, FontOf> = {
  ...Object.fromEntries(kindNames.map((name) => [`${name}, numbered from 1`, numbered(name)])),
  'a TrueType font numbered from 33': numbered('a TrueType font', { first: 33 }),
  'a Type 3 font numbered from 33': numbered('a Type 3 font', { first: 33 }),
  'a TrueType font for letters whose codes have names': changed(
    numbered('a TrueType font whose codes have names'),
    FOR_LETTERS,
  ),
  'a TrueType font with an encoding that gives its codes to other letters': changed(
    numbered('a TrueType font', { first: 33, firstInUnicode: 33 }),
    [0, '/FontDescriptor', '/Encoding /MacRomanEncoding /FontDescriptor'],
    FOR_LETTERS,
  ),
  'a Type 1 font that only names its letters itself': changed(
    numbered('a Type 1 font with its own codes', { nameOf }),
    WITHOUT_TEXTS,
  ),
  'a TrueType font that stands in the page': inPage(numbered('a TrueType font')),
  'a TrueType font numbered backwards': (text) =>
    numbered('a TrueType font')(unique(text).reverse().join('')),
  'a TrueType font numbered before half of the text was moved': (text) =>
    numbered('a TrueType font')(text.slice(halfOf(text)) + text.slice(0, halfOf(text))),
  'a TrueType font for glyphs by number with its own map of codes': withMapOfCodes,
  'a CFF font with the codes of Windows': withCodesOfWindows('FontFile3', (letters) =>
    stream(cffOf(letters), '/Subtype /Type1C'),
  ),
  'a Type 1 font with the codes of Windows': withCodesOfWindows('FontFile', (letters) =>
    stream(type1Of(letters)),
  ),
}

/** Some programs work the tag of a font out from the order in which the text uses its letters. */
const taggedByUse =
  (fontOf: FontOf): FontOf =>
  (text) => {
    const { kind, ...font } = fontOf(text)
    const tag = unique(text.toUpperCase().replace(/[^A-Z]/g, ''))
      .slice(0, 6)
      .join('')
    const withTag = (said: string) => said.replaceAll(TAGGED, TAGGED.replace(/^.{6}/, tag))
    const objects = kind.objects.map((object) =>
      typeof object === 'string'
        ? withTag(object)
        : Buffer.from(withTag(object.toString('latin1')), 'latin1'),
    )
    return { ...font, kind: { ...kind, objects } }
  }

/** The second ones have all their letters in the rest of the page as well. */
const PAIRS = [
  [NAME, 'Timothy Quince'],
  ['Pia Moreth', 'Mia Photer'],
]

describe.each(Object.entries(FONTS))('%s', (_, fontOf) => {
  test.each(PAIRS)('does not tell whether %s or %s was in the file', async (...names) => {
    const files = names.map((name) => letterTo(taggedByUse(fontOf)(name + REST), name))
    const [first, second] = await Promise.all(files.map(redacted))
    expect(Buffer.compare(first!, second!)).toBe(0)
  })

  test('draws the other letters as before', async () => {
    const file = letterTo(fontOf(NAME + REST), NAME)
    await expectSameBelow(await redacted(file), file)
  })
})

test('the lists of a font do not tell of the text when its numbers do not', async () => {
  const [first, second] = await Promise.all(
    PAIRS[1]!.map(async (name) => {
      const use = unique(name + REST)
      const text = use.toSorted().join('')
      const byNumber = numbered('a TrueType font for glyphs by number', { listed: use.join('') })
      const widths = use.map(
        (sign) => `${text.indexOf(sign) + 1} [${300 + 3 * sign.charCodeAt(0)}]`,
      )
      const font = changed(byNumber, [4, /\/W \[.*?\]\]/, `/W [${widths.join(' ')}]`])
      return redacted(letterTo(taggedByUse(() => font(text))(name + REST), name))
    }),
  )
  expect(Buffer.compare(first!, second!)).toBe(0)
})

test('no two fonts that lost text have the same tag', async () => {
  const fonts = [1, 2].map(() => numbered('a TrueType font')(NAME + REST))
  const [first, second] = fonts.map(({ kind }, index) => moved(kind, index * kind.objects.length))
  const drawing = `${shown(fonts[0]!, NAME, 200)}${shown(fonts[0]!, REST, 100)}`
  const other = drawing.replaceAll('/Letters', '/Others').replaceAll(/\b20 (\d+) Td/g, '180 $1 Td')
  const names = `/Letters 100 0 R /Others ${100 + first!.length} 0 R`
  const file = pdfOf([{ drawing: drawing + other, fonts: names }], [...first!, ...second!])
  const tags = (await everythingIn(await redacted(file))).match(/[A-Z]{6}(?=\+Letters)/g)
  expect(new Set(tags).size).toBe(2)
})

test('the space between words stays as wide as it was, whatever letter has the code of the space', async () => {
  const font = numbered('a TrueType font', { first: 20 })(NAME + REST)
  const drawing = `7 Tw ${shown(font, NAME, 200)}${shown(font, REST, 100)}`
  const file = pdfOf([{ drawing, fonts: '/Letters 100 0 R' }], font.kind.objects)
  await expectSameBelow(await redacted(file), file)
})

test('a letter that is put together from others is drawn as before', async () => {
  const text = `${NAME}${REST}\u00e9`
  const letters = inOrderOfUse(text)
  const glyphOf = (sign: string) => unique(text).indexOf(sign) + 1
  const put = letters.map((letter, index) =>
    index === letters.length - 1 ? { ...letter, parts: [glyphOf('k'), glyphOf('e')] } : letter,
  )
  const kind = kindsOf(put, textsOf(text))['a TrueType font for glyphs by number']
  const font = { kind, codeIn: (sign: string) => letters[glyphOf(sign) - 1]!.code }
  const drawing = shown(font, NAME, 200) + shown(font, `${REST}\u00e9`, 100)
  const file = pdfOf([{ drawing, fonts: '/Letters 100 0 R' }], kind.objects)
  await expectSameBelow(await redacted(file), file)
})

test('a letter that is put together from one without a drawing is drawn as before', async () => {
  const text = `${NAME}\u2009${REST}`
  const letters = inOrderOfUse(text)
  const glyphOf = (sign: string) => unique(text).indexOf(sign) + 1
  const put = letters.map((letter, index): Letter => {
    if (index === glyphOf('\u2009') - 1) return { ...letter, box: [0, 0, 0, 0] }
    return index === glyphOf(' ') - 1 ? { ...letter, parts: [glyphOf('\u2009')] } : letter
  })
  const kind = kindsOf(put, textsOf(text))['a TrueType font for glyphs by number']
  const objects = kind.objects.with(3, stream(trueTypeOf(put, [50, 0, 400, 900])))
  const codeIn = (sign: string) => letters[glyphOf(sign) - 1]!.code
  const file = letterTo({ kind: { ...kind, objects }, codeIn }, NAME)
  await expectSameBelow(await redacted(file), file)
})

test('letters whose names the file leaves to the standard are drawn as before', async () => {
  const capitals = [...unique(NAME + REST)].filter((sign) => /[A-Z]/.test(sign))
  const letters = unique(NAME + REST).map((sign) => {
    const code = capitals.indexOf(sign) + 1
    return letterOf(sign, code || sign.charCodeAt(0), code ? sign : '', sign.charCodeAt(0))
  })
  const codeIn = (sign: string) => letters[unique(NAME + REST).indexOf(sign)]!.code
  const given = {
    kind: kindsOf(letters, textsOf(NAME + REST))['a TrueType font'],
    codeIn,
  }
  const names = `/Encoding << /Differences [1 ${capitals.map((sign) => `/${sign}`).join('')}] >>`
  const font = changed(() => given, [0, '/FontDescriptor', `${names} /FontDescriptor`], FOR_LETTERS)
  const file = letterTo(font(''), NAME)
  await expectSameBelow(await redacted(file), file)
})

test('a letter keeps the name that it has in every font, also when the name ends in a number', async () => {
  const cyrillic = (_: string, index: number) => `afii${10017 + index}`
  const font = changed(
    numbered('a TrueType font whose codes have names', { nameOf: cyrillic }),
    FOR_LETTERS,
  )
  const said = await everythingIn(await redacted(letterTo(font(NAME + REST), NAME)))
  expect(said).toContain(cyrillic('P', unique(NAME + REST).indexOf('P')))
})

test('a letter without a drawing is not taken for another when more letters than drawings are there', async () => {
  const text = `${NAME}${REST}\u2603`
  const { kind, codeIn } = numbered('a TrueType font for glyphs by number')(text)
  const glyphs = [
    0,
    ...unique(text).map((sign, index) => (sign === '\u2603' ? 0 : (index % 3) + 1)),
  ]
  const map = Buffer.from(Uint16Array.from(glyphs).buffer).swap16()
  const objects = [
    ...kind.objects.with(3, stream(trueTypeOf(inOrderOfUse('abc')))),
    stream(map),
  ].map((object) =>
    typeof object === 'string'
      ? object.replace('/CIDToGIDMap /Identity', `/CIDToGIDMap ${100 + kind.objects.length} 0 R`)
      : object,
  )
  const font = { kind: { ...kind, objects }, codeIn }
  const drawing = shown(font, NAME, 200) + shown(font, `${REST}\u2603`, 100)
  const finished = await redacted(pdfOf([{ drawing, fonts: '/Letters 100 0 R' }], objects))
  const [page] = await readPages(finished, await open(finished), new Set([0]))
  expect(page!.readings[0]!.text).toContain(`${REST}\u2603`)
})

const has = async (file: Uint8Array, program: Buffer) =>
  (await everythingIn(file)).includes(program.toString('latin1'))

describe('a font keeps its numbers', () => {
  test('when no text of it was removed', async () => {
    const [head, body] = [NAME, REST].map(numbered('a TrueType font'))
    const drawing = shown(head!, NAME, 200).replace('/Letters', '/Head') + shown(body!, REST, 100)
    const program = trueTypeOf(inOrderOfUse(REST))
    const objects = [...head!.kind.objects, ...moved(body!.kind, head!.kind.objects.length)]
    const file = pdfOf([{ drawing, fonts: '/Head 100 0 R /Letters 104 0 R' }], objects)
    expect(await has(file, program)).toBe(true)
    expect(await has(await redacted(file), program)).toBe(true)
  })

  test('when they do not follow the text', async () => {
    const text = [...unique(NAME + REST)].sort().join('')
    const font = numbered('a TrueType font')(text)
    const finished = await PDFDocument.load(await redacted(letterTo(font, NAME)))
    const [codes] = drawnIn(finished).codes.values()
    expect(new Set(codes)).toEqual(new Set([...REST].map(font.codeIn)))
  })

  test.each([undefined, 0xfffd])('when it says %s for some letters', async (unsaid) => {
    const text = [...unique(NAME + REST)].sort().join('')
    const font = numbered('a TrueType font', { said: NAME, unsaid })(text)
    const { bytes } = await redactForGood(letterTo(font, NAME), [ON_THE_NAME], KEEP)
    const [codes] = drawnIn(await PDFDocument.load(bytes)).codes.values()
    expect(new Set(codes)).toEqual(new Set([...REST].map(font.codeIn)))
  })
})

describe('nothing is given', () => {
  test('when letters that the file does not name have numbers in the order of the text', async () => {
    const font = numbered('a TrueType font', { said: NAME })(NAME + REST)
    const refusal = await refusalOf(letterTo(font, NAME), [ON_THE_NAME], KEEP)
    expect(refusal.message).toMatch(/order of the letters/)
    expect(refusal.places).toMatchObject([{ page: 0 }])
  })

  test('when a drawing takes its fonts from each page that shows it', async () => {
    const font = numbered('a TrueType font')(NAME + REST)
    const { objects } = font.kind
    const other = objects.length + 100
    const form = stream(shown(font, REST, 100), '/Type /XObject /Subtype /Form /BBox [0 0 400 300]')
    const resources = `/XObject << /Shared ${2 * objects.length + 100} 0 R >>`
    const file = pdfOf(
      [
        { drawing: shown(font, NAME, 200), fonts: '/Letters 100 0 R' },
        { drawing: '/Shared Do', fonts: '/Letters 100 0 R', resources },
        { drawing: '/Shared Do', fonts: `/Letters ${other} 0 R`, resources },
      ],
      [...objects, ...moved(font.kind, objects.length), form],
    )
    expect((await refusalOf(file, [ON_THE_NAME])).message).toMatch(/drawing/)
  })
})
