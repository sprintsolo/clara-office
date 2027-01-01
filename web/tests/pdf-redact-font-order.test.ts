import { PDFDocument } from 'pdf-lib'
import { describe, expect, test } from 'vitest'
import { chainPdfium, loadPdfium, withDocument } from '../../apps/pdf/src/main/text-edit'
import { pdfOf, stream } from '../library/files/tests/pdfs'
import { redactForGood, type Area } from '../pdf/redact'
import { drawnCodesOf } from '../pdf/redact/drawn-codes'
import { pixelsOf } from '../pdf/redact/pixels'
import { everythingIn, refusalOf, REFUSE } from './redacted-pdfs'
import { hex, kindsOf, showing, type Kind } from './sample-fonts'
import { cffOf, trueTypeOf, type1Of, type Letter } from './small-fonts'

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
const PRIVATE_USE = 0xe000
/** The letters have numbers in the order in which the text first uses them, as many programs give them. */
const inOrderOfUse = (text: string, first = 1) =>
  unique(text).map((sign, index) =>
    letterOf(sign, first + index, `g${index + 1}`, PRIVATE_USE + index),
  )
const textsOf =
  (text: string, said = text) =>
  (codes: readonly number[], digits: number) => {
    const lines = codes.flatMap((code, index) => {
      const sign = unique(text)[index]!
      return said.includes(sign) ? [`<${hex(code, digits)}> <${hex(sign.charCodeAt(0), 4)}>`] : []
    })
    return stream(`/CIDInit /ProcSet findresource begin 12 dict begin begincmap
/CMapName /Letters def /CMapType 2 def
1 begincodespacerange <${hex(0, digits)}> <${'f'.repeat(digits)}> endcodespacerange
${lines.length} beginbfchar
${lines.join('\n')}
endbfchar endcmap end end`)
  }

type Letters = { kind: Kind; codeIn(sign: string): number }
const shown = ({ kind, codeIn }: Letters, text: string, y: number) =>
  showing([...text].map(codeIn), kind.codeOf, { size: 10, y })
const letterTo = (font: Letters, name: string) =>
  pdfOf(
    [{ drawing: shown(font, name, 200) + shown(font, REST, 100), fonts: '/Letters 100 0 R' }],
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
const numbered = (name: (typeof kindNames)[number], first?: number, said?: string): FontOf => {
  return (text) => {
    const letters = inOrderOfUse(text, first)
    const codeIn = (sign: string) => letters[unique(text).indexOf(sign)]!.code
    return { kind: kindsOf(letters, textsOf(text, said))[name], codeIn }
  }
}
const SIGNS = new Map([
  [' ', 'space'],
  [',', 'comma'],
  ['.', 'period'],
])
/** The codes are those of everybody, and only the glyphs in the program have numbers in the order of use. */
const withCodesOfWindows =
  (file: string, programOf: (letters: readonly Letter[]) => Buffer, subtype = 'Type1'): FontOf =>
  (text) => {
    const letters = unique(text).map((sign) => {
      const code = sign.charCodeAt(0)
      return letterOf(sign, code, SIGNS.get(sign) ?? sign, code)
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
  'a TrueType font numbered from 33': numbered('a TrueType font', 33),
  'a Type 3 font numbered from 33': numbered('a Type 3 font', 33),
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

/** The second ones have all their letters in the rest of the page as well. */
const PAIRS = [
  [NAME, 'Timothy Quince'],
  ['Pia Moreth', 'Mia Photer'],
]

describe.each(Object.entries(FONTS))('%s', (_, fontOf) => {
  test.each(PAIRS)('does not tell whether %s or %s was in the file', async (...names) => {
    const files = names.map((name) => letterTo(fontOf(name + REST), name))
    const [first, second] = await Promise.all(files.map(redacted))
    expect(Buffer.compare(first!, second!)).toBe(0)
  })

  test('draws the other letters as before', async () => {
    const file = letterTo(fontOf(NAME + REST), NAME)
    await expectSameBelow(await redacted(file), file)
  })
})

test('the space between words stays as wide as it was, whatever letter has the code of the space', async () => {
  const font = numbered('a TrueType font', 20)(NAME + REST)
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

const moved = ({ objects }: Kind, by: number) =>
  objects.map((object) =>
    typeof object === 'string'
      ? object.replace(/\b(10\d) 0 R/g, (_, number) => `${Number(number) + by} 0 R`)
      : object,
  )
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
    const [codes] = drawnCodesOf(finished).values()
    expect(new Set(codes)).toEqual(new Set([...REST].map(font.codeIn)))
  })

  test('when the file does not say what all of its letters are', async () => {
    const text = [...unique(NAME + REST)].sort().join('')
    const font = numbered('a TrueType font', 1, NAME)(text)
    const { bytes } = await redactForGood(letterTo(font, NAME), [ON_THE_NAME], KEEP)
    const [codes] = drawnCodesOf(await PDFDocument.load(bytes)).values()
    expect(new Set(codes)).toEqual(new Set([...REST].map(font.codeIn)))
  })
})

describe('nothing is given', () => {
  test('when letters that the file does not name have numbers in the order of the text', async () => {
    const font = numbered('a TrueType font', 1, NAME)(NAME + REST)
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
