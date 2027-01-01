import { decodePDFRawStream, PDFDocument, PDFHexString, PDFRawStream } from 'pdf-lib'
import { describe, expect, test } from 'vitest'
import { pdfOf, stream, text } from '../library/files/tests/pdfs'
import { redactForGood, type Area, type RedactOptions } from '../pdf/redact'
import { everythingIn, NAME, ON_FIRST_PAGE, REFUSE, refusalOf } from './redacted-pdfs'

const KEEP: RedactOptions = { ...REFUSE, elsewhere: 'keep' }
const FORM = '/Type /XObject /Subtype /Form /BBox [0 0 160 20]'
const FONTS = '/Resources << /Font << /F 109 0 R >> >>'
const HELVETICA = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'
const lookOf = (words: string, more = '') => stream(text(words, 2, 4), `${FORM} ${FONTS} ${more}`)
const RECT = [20, 100, 180, 120]

type Given = { entries: string; looks?: (string | Buffer)[]; form?: string; rect?: number[] }
const withOver = ({ entries, looks = [], form = '', rect = RECT }: Given) =>
  pdfOf(
    [
      { drawing: text(NAME, 100, 200) },
      { drawing: text('Second page', 20, 200), entries: '/Annots [100 0 R]' },
    ],
    [
      `<< /Type /Annot /Rect [${rect.join(' ')}] ${entries} >>`,
      ...looks,
      ...Array<string>(8 - looks.length).fill('null'),
      HELVETICA,
    ],
    `/AcroForm << /Fields [${entries.includes('/Widget') ? '100 0 R' : ''}] ${form} >>`,
  )

const STAMP = '/Subtype /Stamp /AP << /N 101 0 R >>'
const CHECKBOX =
  '/Subtype /Widget /FT /Btn /T (agreed) /AP << /N << /On 101 0 R /Else 102 0 R >> >>'

describe('the look of a comment or a field', () => {
  const looks = [lookOf(NAME), lookOf('Else')]

  test.each([
    ['is printed', `${STAMP} /F 4`],
    ['is only seen on paper', `${STAMP} /F 36`],
    ['is that of the state', `${CHECKBOX} /F 4 /AS /On`],
    ['is that of the value', `${CHECKBOX} /F 4 /V /On`],
  ])('is seen when it %s', async (_, entries) => {
    const { places } = await refusalOf(withOver({ entries, looks }), [ON_FIRST_PAGE])
    expect(places).toEqual([{ page: 1, rect: expect.any(Array) as Area['rect'] }])
  })

  test.each([
    ['is hidden', `${STAMP} /F 2`],
    ['is that of another state', `${CHECKBOX} /F 4 /AS /Else`],
    ['is that of a state that has none', `${CHECKBOX} /F 4 /AS /Off`],
  ])('goes when it %s', async (_, entries) => {
    const { bytes, stillShown } = await redactForGood(
      withOver({ entries, looks }),
      [ON_FIRST_PAGE],
      REFUSE,
    )
    expect(stillShown).toEqual([])
    expect(await everythingIn(bytes)).not.toContain(NAME)
  })

  test('is read with fonts that it names in another part of the file', async () => {
    const letters = [...new Set(NAME)]
    const coded = [...NAME].map((each) => String.fromCharCode(65 + letters.indexOf(each))).join('')
    const names = letters.map((each) => (each === ' ' ? '/space' : `/${each}`)).join(' ')
    const apart = [
      stream(text(coded, 2, 4), `${FORM} /Resources 102 0 R`),
      '<< /Font << /F 103 0 R >> >>',
      `<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding << /Differences [65 ${names}] >> >>`,
    ]
    const file = withOver({ entries: `${STAMP} /F 4`, looks: apart })
    expect((await refusalOf(file, [ON_FIRST_PAGE])).places).toHaveLength(1)
  })

  test('is found where its matrix and the place put it', async () => {
    const turned = lookOf(NAME, '/Matrix [0 1 -1 0 0 0]')
    const file = withOver({ entries: `${STAMP} /F 4`, looks: [turned], rect: [200, 20, 220, 180] })
    const { places } = await refusalOf(file, [ON_FIRST_PAGE])
    const [left, bottom, right, top] = (places[0] as Area).rect.map(Math.round)
    expect([left! >= 200, bottom, right! <= 220, top! > 100 && top! < 180]).toEqual([
      true,
      22,
      true,
      true,
    ])
  })

  test('is no content when it is a picture', async () => {
    const picture =
      '/Subtype /Image /Width 1 /Height 1 /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /DCTDecode'
    const file = withOver({
      entries: `${STAMP} /F 4`,
      looks: [`<< ${picture} /Length 4 >>\nstream\n\u00ff\u00d8\u00ff\u00d9\nendstream`],
    })
    expect((await redactForGood(file, [ON_FIRST_PAGE], REFUSE)).stillShown).toEqual([])
  })
})

test('a choice that the words name stays one, by a name that every program reads', async () => {
  const file = withOver({
    entries:
      '/Subtype /Widget /F 4 /FT /Btn /T (payee) /V /Harriet /AS /Harriet /AP << /N << /Harriet 101 0 R /Off 102 0 R >> >>',
    looks: [lookOf('x'), lookOf('')],
  })
  const { bytes, changed } = await redactForGood(file, [ON_FIRST_PAGE], REFUSE)
  const payee = (await PDFDocument.load(bytes)).getForm().getCheckBox('payee')
  expect(payee.isChecked()).toBe(true)
  expect(String(payee.acroField.getValue())).toBe('/***')
  expect(changed).toEqual([{ before: { field: 'payee' }, after: { field: 'payee' } }])
})

describe('what a viewer writes itself', () => {
  const FIELD = `/Subtype /Widget /F 4 /FT /Tx /T (owner) /V (${NAME})`
  const FREE_TEXT = `/Subtype /FreeText /F 4 /Contents (${NAME})`
  const WITH_LOOK = '/AP << /N 101 0 R >>'
  const SHOWN = { page: 1, rect: RECT }

  test.each<[string, Given]>([
    ['a field without a look', { entries: FIELD }],
    ['a free text without a look', { entries: FREE_TEXT }],
    ['a look that is not there', { entries: `${FIELD} ${WITH_LOOK}` }],
    ['a look without letters', { entries: `${FIELD} ${WITH_LOOK}`, looks: [lookOf('')] }],
    [
      'a look that is no content',
      { entries: `${FREE_TEXT} ${WITH_LOOK}`, looks: [stream(')))<<[ zz', FORM)] },
    ],
    [
      'a form that wants new looks',
      {
        entries: `${FIELD} ${WITH_LOOK}`,
        looks: [lookOf('Before')],
        form: '/NeedAppearances true',
      },
    ],
    [
      'a field with its text in HTML alone',
      { entries: `/Subtype /Widget /F 4 /FT /Tx /T (owner) /RV (<p>${NAME}</p>)` },
    ],
    [
      'the text on a button',
      {
        entries: `/Subtype /Widget /F 4 /FT /Btn /Ff 65536 /T (owner) /MK << /CA (${NAME}) >>`,
      },
    ],
    [
      'a choice with a name of its own',
      {
        entries: `/Subtype /Widget /F 4 /FT /Ch /Ff 131072 /T (owner) /V (hb) /Opt [[(hb) (${NAME})]]`,
      },
    ],
  ])('is shown: %s', async (_, given) => {
    const file = withOver(given)
    expect((await refusalOf(file, [ON_FIRST_PAGE])).places).toEqual([SHOWN])
    const { bytes, stillShown } = await redactForGood(file, [ON_FIRST_PAGE], KEEP)
    expect(stillShown).toEqual([{ text: NAME, places: [SHOWN] }])
    expect(await everythingIn(bytes)).toContain(NAME)
  })

  test('is not shown when the look says something else, or for a password', async () => {
    const other = withOver({ entries: `${FIELD} ${WITH_LOOK}`, looks: [lookOf('Else')] })
    const password = withOver({ entries: `${FIELD} /Ff 8192` })
    for (const file of [other, password]) {
      const { bytes, changed } = await redactForGood(file, [ON_FIRST_PAGE], REFUSE)
      expect(changed).toEqual([{ before: { field: 'owner' }, after: { field: 'owner' } }])
      expect((await PDFDocument.load(bytes)).getForm().getTextField('owner').getText()).toBe('■■■')
    }
  })

  test('is refused when the look is damaged', async () => {
    const damaged = `<< ${FORM} /Filter /FlateDecode /Length 9 >>\nstream\nabcdefghi\nendstream`
    const file = withOver({ entries: `${FREE_TEXT} ${WITH_LOOK}`, looks: [damaged] })
    expect((await refusalOf(file, [ON_FIRST_PAGE], KEEP)).message).toContain('cannot be unpacked')
  })
})

describe('of two removed names, a place keeps only the one that it shows', () => {
  const BOTH: Area[] = [
    { page: 0, rect: [98, 196, 140, 212] },
    { page: 0, rect: [98, 146, 140, 162] },
  ]
  const ofAlice = ({ entries, looks = [lookOf('Alice')] }: Given, more: readonly string[] = []) =>
    pdfOf(
      [
        { drawing: text('Alice', 100, 200) + text('Bob', 100, 150) },
        { drawing: text('Second page', 20, 200), entries: '/Annots [100 0 R]' },
      ],
      [
        `<< /Type /Annot /F 4 /Rect [${RECT.join(' ')}] ${entries} >>`,
        ...looks,
        ...Array<string>(8 - looks.length).fill('null'),
        HELVETICA,
        ...more,
      ],
      `/AcroForm << /Fields [${entries.includes('/Parent') ? '110 0 R' : entries.includes('/Widget') ? '100 0 R' : ''}] >>`,
    )
  const LOOK = '/AP << /N 101 0 R >>'
  const DROPDOWN = `/Subtype /Widget /FT /Ch /Ff 131072 /T (owner) ${LOOK}`

  test.each<[string, Given, string[]?]>([
    [
      'the other choices of a dropdown',
      { entries: `${DROPDOWN} /V (Alice) /Opt [(Alice) (Bob) (Alice, Bob)]` },
    ],
    [
      'the value behind the name of a choice',
      { entries: `${DROPDOWN} /V (Bob) /Opt [[(Bob) (Alice)] [(c) (Carol)]]` },
    ],
    [
      'a longer value than the look has',
      { entries: `/Subtype /Widget /FT /Tx /T (owner) ${LOOK} /V (Alice\\nBob) /RV (<p>Bob</p>)` },
    ],
    [
      'the value of the field above',
      { entries: `/Subtype /Widget /Parent 110 0 R ${LOOK}` },
      ['<< /FT /Tx /T (owner) /V (Alice, Bob) /RV (<p>Alice</p><p>Bob</p>) /Kids [100 0 R] >>'],
    ],
    [
      'a longer text than the look of a comment has',
      { entries: `/Subtype /FreeText ${LOOK} /Contents (Alice, Bob) /RC (<p>Alice, Bob</p>)` },
    ],
    [
      'the look for the mouse',
      {
        entries: '/Subtype /FreeText /Contents (Alice) /AP << /N 101 0 R /R 102 0 R /D 102 0 R >>',
        looks: [lookOf('Alice'), lookOf('Bob')],
      },
    ],
    [
      'the other texts of a button',
      {
        entries: `/Subtype /Widget /FT /Btn /Ff 65536 /T (owner) ${LOOK} /MK << /CA (Alice) /AC (Bob) /RC (Bob) >>`,
      },
    ],
    [
      'the texts that no page shows',
      { entries: `${DROPDOWN} /V (Alice) /TU (Bob) /DV (Bob) /TM (Bob) /Contents (Bob)` },
    ],
  ])('and not %s', async (_, given, more) => {
    const { bytes, stillShown } = await redactForGood(ofAlice(given, more), BOTH, KEEP)
    expect(stillShown).toEqual([
      { text: 'Alice', places: [{ page: 1, rect: expect.any(Array) as Area['rect'] }] },
    ])
    const said = await everythingIn(bytes)
    expect(said).toContain('Alice')
    expect(said).not.toContain('Bob')
  })

  const spoken = (words: string, inside: string) =>
    `/Span << /ActualText (${words}) >> BDC ${inside} EMC\n`
  const MARK = text('x', 20, 20)

  test.each([
    ['as it is spoken', spoken('Alice', MARK), ['Alice']],
    ['and not what an outer tag says', spoken('Bob', spoken('Alice', MARK)), ['■■■', 'Alice']],
    [
      'and not what stands for spaces',
      spoken('Bob', text(' ', 20, 20)) + text('Alice', 20, 50),
      ['■■■'],
    ],
  ])('%s', async (_, drawing, said) => {
    const file = pdfOf([
      { drawing: text('Alice', 100, 200) + text('Bob', 100, 150) },
      { drawing },
      { drawing: text('Bob', 20, 20) },
    ])
    const { bytes } = await redactForGood(file, BOTH, KEEP)
    const { context } = await PDFDocument.load(bytes)
    const contents = context
      .enumerateIndirectObjects()
      .flatMap(([, object]) =>
        object instanceof PDFRawStream ? [Buffer.from(decodePDFRawStream(object).decode())] : [],
      )
    const texts = contents.flatMap((content) =>
      [...content.toString('latin1').matchAll(/ActualText (\(\w+\)|<[\dA-F]+>)/g)].map(
        ([, words]) =>
          words!.startsWith('<')
            ? PDFHexString.of(words!.slice(1, -1)).decodeText()
            : words!.slice(1, -1),
      ),
    )
    expect(texts).toEqual(said)
  })

  test('and the chosen one of a dropdown stays chosen', async () => {
    const file = ofAlice({ entries: `${DROPDOWN} /V (Alice) /Opt [(Alice) (Bob) (Carol)]` })
    const { bytes } = await redactForGood(file, BOTH, KEEP)
    const owner = (await PDFDocument.load(bytes)).getForm().getDropdown('owner')
    expect([owner.getSelected(), owner.getOptions()]).toEqual([
      ['Alice'],
      ['Alice', '■■■', 'Carol'],
    ])
  })

  test('and a name of the page beside a field is none that the field shows', async () => {
    const document = await PDFDocument.load(
      ofAlice({ entries: `${DROPDOWN} /V (Alice) /Opt [(Alice) (Bob)]` }),
    )
    const [, second] = document.getPages()
    second!.node.addContentStream(
      document.context.register(document.context.flateStream(text('Bob', 22, 96))),
    )
    const { bytes, stillShown } = await redactForGood(await document.save(), BOTH, KEEP)
    expect(stillShown.map((each) => each.text).sort()).toEqual(['Alice', 'Bob'])
    const owner = (await PDFDocument.load(bytes)).getForm().getDropdown('owner')
    expect(owner.getOptions()).toEqual(['Alice', '■■■'])
  })

  test('and the state of a button has the name that its looks have', async () => {
    const file = ofAlice({
      entries:
        '/Subtype /Widget /FT /Btn /T (owner) /V /Alice /AS /Alice /AP << /N << /Alice 101 0 R /Off 102 0 R >> >>',
      looks: [lookOf('Alice'), lookOf('')],
    })
    const { bytes } = await redactForGood(file, BOTH, KEEP)
    const owner = (await PDFDocument.load(bytes)).getForm().getCheckBox('owner')
    expect([owner.isChecked(), String(owner.acroField.getValue())]).toEqual([true, '/***'])
  })
})
