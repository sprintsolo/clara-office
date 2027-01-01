import { zipSync } from 'fflate'
import { afterEach, describe, expect, test } from 'vitest'
import type { PdfContent, ReadAnswer } from '../contract'
import { editingProcesses, inRepo, run, sample, type Run } from './library'
import { inFontWithoutFile, pdfOf, planOf, stream, text } from './pdfs'

const contract = sample('contract.pdf')
const form = sample('form.pdf')
const LOCKED: [name: string, open: string, owner: string][] = [
  ['contract-locked.pdf', '열려라 café', 'owner'],
  ['form-locked.pdf', 'open', 'owner'],
]
type Read = Partial<Run> & { find?: readonly string[]; password?: string }

afterEach(() => expect(editingProcesses()).toEqual([]))

async function answerTo(source: Uint8Array, { find, password, ...options }: Read = {}) {
  const { answer, error, stderr } = await run({
    request: { source, find, password } as unknown as Run['request'],
    call: 'library.read(request, limits)',
    ...options,
  })
  if (!answer) throw new Error(error ?? stderr)
  return answer as unknown as ReadAnswer
}

async function contentOf(source: Uint8Array, options?: Read): Promise<PdfContent> {
  const answer = await answerTo(source, options)
  if (answer.status !== 'done' || answer.format !== 'pdf') throw new Error(JSON.stringify(answer))
  return answer.content
}

const linesOf = ({ pages }: PdfContent) => pages.map(({ lines }) => lines.map((line) => line.text))

test('a contract is read with its places', async () => {
  const content = await contentOf(contract)
  expect(linesOf(content)).toEqual([
    [
      '물품 공급 계약서',
      '제1조 (목적) 이 계약은 갑이 을에게 물품을 공급하는 조건을 정한다. 을은 물품을 받은 날부터',
      '삼십 일 안에 대금을 지급하고, 지급이 늦어지면 지연 손해금을 더한다.',
      'Total price: 12,500,000 KRW',
      ...['품목', '수량', '금액', 'Desk', '10', '5,000,000', '의자', '50', '7,500,000'],
      'Terms on the web',
      'See the signatures',
    ],
    ['Signatures'],
    [],
    ['Turned page'],
  ])
  const [first, , scan, turned] = content.pages
  expect(first).toMatchObject({ place: { page: 0 }, label: 'A-1', rotation: 0, hasText: true })
  expect(first!.lines[3]).toEqual({
    place: { page: 0, rect: [62.83, 688.082, 202.838, 699.478] },
    text: 'Total price: 12,500,000 KRW',
    fontSize: 11,
    font: 'GenOfficeSansKR',
    color: [200, 0, 0],
  })
  expect(scan).toMatchObject({ label: 'i', hasText: false })
  expect(turned).toMatchObject({ box: [20, 20, 500, 400], rotation: 90 })
  expect(first!.annotations).toEqual([
    {
      place: { page: 0, rect: [500, 760, 520, 780] },
      kind: 'note',
      text: '가격을 확인해 주세요',
      author: '김하나',
      date: '2026-01-02T00:00:00.000Z',
      annot: {
        ...{ pageIndex: 0, objNum: 19, type: 'note' },
        rect: [500, 760, 520, 780],
        contents: '가격을 확인해 주세요',
      },
    },
    {
      place: { page: 0, rect: [500, 760, 520, 780] },
      kind: 'note',
      text: 'Checked.',
      author: 'Lee',
      date: '2026-01-03T00:00:00.000Z',
      answerTo: 0,
      annot: {
        ...{ pageIndex: 0, objNum: 20, type: 'note' },
        rect: [500, 760, 520, 780],
        contents: 'Checked.',
      },
    },
    {
      place: { page: 0, rect: [60, 680, 220, 700] },
      kind: 'highlight',
      annot: {
        ...{ pageIndex: 0, objNum: 21, type: 'highlight' },
        rect: [60, 680, 220, 700],
        quadPoints: [60, 700, 220, 700, 60, 680, 220, 680],
        contents: '',
      },
    },
  ])
  expect(first!.links.map(({ target }) => target)).toEqual([
    'https://example.com/terms?id=1',
    { page: 1 },
  ])
  const { pages: _, ...rest } = content
  expect(rest).toEqual({
    fields: [],
    signatures: [],
    bookmarks: [
      {
        place: { bookmark: [0] },
        title: '물품 공급 계약서',
        target: { page: 0 },
        top: 781.89,
        children: [
          {
            place: { bookmark: [0, 0] },
            title: '제1조 목적',
            target: { page: 0 },
            top: 741.89,
            children: [],
          },
        ],
      },
      {
        place: { bookmark: [1] },
        title: 'Signatures',
        target: { page: 1 },
        top: 781.89,
        children: [],
      },
    ],
    attachments: [{ place: { attachment: '수량.csv' }, size: 25, description: 'The prices' }],
    properties: {
      title: '물품 공급 계약서',
      author: 'Clara Office',
      subject: 'Supply contract',
      keywords: 'contract, 계약',
      creator: 'make_pdfs.py',
    },
    allowed: { change: true, annotate: true, copy: true, print: true },
    hasTags: false,
    hasXfa: false,
  })
})

test('a form is read with what was filled in', async () => {
  const { fields } = await contentOf(form)
  const place = (widgetId: string, ...rect: number[]) => ({ place: { page: 0, rect }, widgetId })
  const free = { required: false, readOnly: false }
  expect(fields).toEqual([
    {
      place: { field: 'name' },
      kind: 'text',
      value: '홍길동 Hong',
      required: true,
      readOnly: false,
      widgets: [place('5R', 100, 290, 380, 315)],
    },
    {
      place: { field: 'agree' },
      kind: 'checkbox',
      value: true,
      ...free,
      widgets: [place('6R', 100, 255, 120, 275)],
    },
    {
      place: { field: 'way' },
      kind: 'radio',
      value: 'post',
      ...free,
      options: ['mail', 'post'],
      widgets: [
        { ...place('15R', 100, 215, 120, 235), option: 'mail' },
        { ...place('16R', 160, 215, 180, 235), option: 'post' },
      ],
    },
    {
      place: { field: 'city' },
      kind: 'choice',
      value: 'Busan',
      ...free,
      options: ['Seoul', 'Busan'],
      widgets: [place('8R', 100, 170, 380, 195)],
    },
    {
      place: { field: 'colors' },
      kind: 'choice',
      value: ['red', 'blue'],
      required: false,
      readOnly: true,
      options: ['red', 'green', 'blue'],
      widgets: [place('9R', 100, 100, 380, 160)],
    },
    {
      place: { field: 'sign here' },
      kind: 'signature',
      value: null,
      ...free,
      widgets: [place('10R', 100, 40, 380, 80)],
    },
  ])
})

test.each([
  ['radio', ['0', '1'], '/Ff 49152 /Opt [(Card) (Bank)]', ['Card', 'Bank']],
  ['radio', ['0', '1'], '/Ff 49152 /Opt [(On) (Off)]', ['On', 'Off']],
  ['checkbox', ['Card', 'Bank'], '', ['Card', 'Bank']],
])('of %s buttons with one name, the chosen one is told', async (kind, names, entries, options) => {
  const [, chosen] = names
  const button = (name: string, index: number) =>
    `<< /Type /Annot /Subtype /Widget /Parent 100 0 R /Rect [${20 + 40 * index} 20 ${40 + 40 * index} 40] /AS /${name === chosen ? name : 'Off'} /AP << /N << /${name} 103 0 R /Off 103 0 R >> >> >>`
  const { fields } = await contentOf(
    pdfOf(
      [{ entries: '/Annots [101 0 R 102 0 R]' }],
      [
        `<< /FT /Btn /T (pay) /Kids [101 0 R 102 0 R] /V /${chosen} ${entries} >>`,
        ...names.map(button),
        stream('', '/Type /XObject /Subtype /Form /BBox [0 0 20 20]'),
      ],
      '/AcroForm << /Fields [100 0 R] >>',
    ),
  )
  expect(fields).toMatchObject([
    {
      kind,
      value: options[1],
      options,
      widgets: options.map((option) => ({ option })),
    },
  ])
})

test('a file that is attached to a place on a page is named there', async () => {
  const { pages, attachments } = await contentOf(
    pdfOf(
      [{ entries: '/Annots [100 0 R]' }],
      [
        '<< /Type /Annot /Subtype /FileAttachment /Rect [20 20 40 40] /FS 101 0 R >>',
        '<< /Type /Filespec /F (prices.csv) /UF (prices.csv) /EF << /F 102 0 R >> >>',
        stream('a,b\n1,2\n', '/Type /EmbeddedFile /Params << /Size 8 >>'),
      ],
    ),
  )
  expect(attachments).toEqual([])
  expect(pages[0]!.annotations).toEqual([
    {
      place: { page: 0, rect: [20, 20, 40, 40] },
      kind: 'fileattachment',
      file: { name: 'prices.csv', size: 8 },
    },
  ])
})

describe('lines', () => {
  const linesIn = async (drawing: string) => (await contentOf(pdfOf([{ drawing }]))).pages[0]!.lines

  test('columns are lines of their own, and words are not', async () => {
    const lines = await linesIn(
      text('One line of two words', 20, 200) + text('Right', 250, 200) + text('Next', 20, 180),
    )
    expect(lines.map((line) => line.text)).toEqual(['One line of two words', 'Right', 'Next'])
  })

  test.each([
    ['1 0 0 1', [100, 47.528, 147.34, 59.6]],
    ['0 1 -1 0', [90.4, 50, 102.472, 97.34]],
    ['-1 0 0 -1', [52.66, 40.4, 100, 52.472]],
    ['0 -1 1 0', [97.528, 2.66, 109.6, 50]],
  ])('text that is turned by %s is a line too', async (turned, rect) => {
    const lines = await linesIn(text('Upwards', 100, 50, turned))
    expect(lines.map((line) => [line.text, line.place.rect])).toEqual([['Upwards', rect]])
  })

  test('raised letters stay in their line', async () => {
    const small = (letters: string, x: number) => `BT /F 8 Tf ${x} 204.4 Td (${letters}) Tj ET\n`
    const lines = await linesIn(
      text('The area is 100 m', 20, 200) + small('2', 113) + text('. See the note', 117.5, 200),
    )
    expect(lines.map((line) => line.text)).toEqual(['The area is 100 m2. See the note'])
  })

  test('text with a font size below zero is a line', async () => {
    const drawing = 'BT /F -12 Tf -1 0 0 -1 20 200 Tm (Hello wide world) Tj ET'
    expect(await linesIn(drawing)).toMatchObject([{ text: 'Hello wide world', fontSize: 12 }])
  })

  test('a line has the font of most of it, also when its letters were written one by one', async () => {
    const letters = Array.from('and its annex', (letter, index) =>
      text(letter, 76 + index * 8, 200),
    )
    const drawing = text('Appendix', 20, 200).replace('/F', '/Bold') + letters.join('')
    const fonts = '/Bold << /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>'
    const { pages } = await contentOf(pdfOf([{ drawing, fonts }]))
    expect(pages[0]!.lines).toMatchObject([{ font: 'Helvetica' }])
  })

  test('text on a slope is one line', async () => {
    const lines = await linesIn(text('Not for sale', 100, 50, '0.7071 0.7071 -0.7071 0.7071'))
    expect(lines.map((line) => line.text)).toEqual(['Not for sale'])
  })
})

describe('find', () => {
  const findIn = async (drawing: string, ...find: string[]) =>
    (await contentOf(pdfOf([{ drawing }]), { find })).matches!

  test('each time that a text stands in the file has its place', async () => {
    const { matches } = await contentOf(contract, { find: ['계약', 'TOTAL price', 'absent'] })
    expect(matches).toEqual([
      { text: '계약', places: [{ page: 0, rect: [156.91, 751.89, 196.91, 772.67] }] },
      { text: '계약', places: [{ page: 0, rect: [142.217, 727.39, 164.217, 738.819] }] },
      { text: 'TOTAL price', places: [{ page: 0, rect: [62.83, 688.082, 115.685, 699.478] }] },
    ])
  })

  test('a text that goes on in the next line has a place in both', async () => {
    const [match, ...others] = await findIn(
      text('The seller', 20, 200) + text('pays the price', 20, 186),
      'seller pays',
    )
    expect(others).toEqual([])
    expect(match!.places.map(({ rect: [, bottom] }) => bottom)).toEqual([197.6, 183.444])
  })

  test('a word that is parted at the end of a line is found', async () => {
    const lines = text('before the deliv-', 20, 200) + text('ery date', 20, 186)
    const [match] = await findIn(lines, 'delivery date')
    expect(match!.places.map(({ rect: [, bottom] }) => bottom)).toEqual([197.6, 183.444])
  })

  test('a Korean word that begins with a number is found in two lines', async () => {
    const source = inFontWithoutFile('제12\n조에', 'HYGoThic-Medium', 'Korea1', 'UniKS-UCS2-H')
    const { matches } = await contentOf(source, { find: ['제12조'] })
    expect(matches![0]!.places).toHaveLength(2)
  })

  test('words that stand apart are not one text', async () => {
    const lines = text('Total', 20, 280) + text('price', 300, 20)
    expect(await findIn(lines, 'Total price')).toEqual([])
  })

  test('rows of hyphens do not keep the search busy', async () => {
    const rows = Array.from({ length: 60 }, (_, row) => text('--', 20, 290 - row * 4))
    const small = rows.join('').replaceAll('/F 12', '/F 4')
    expect(await findIn(small, '-'.repeat(121))).toEqual([])
  })

  test('a text is taken as it is written, and not as a pattern', async () => {
    const found = await findIn(text('a.c abc \\(1+1\\)', 20, 200), 'a.c', '(1+1)')
    expect(found.map((match) => match.text)).toEqual(['a.c', '(1+1)'])
  })

  test('only a PDF is searched', async () => {
    expect(await answerTo(sample('report.docx'), { find: ['a'] })).toEqual({
      status: 'unsupported',
      edit: null,
      reason: 'Only a PDF is searched. Leave out "find", and look in the content.',
    })
  })

  test.each([['a'], [['']], [[1]], [['a'.repeat(1_001)]]])(
    '%j is no list of texts',
    async (find) => {
      await expect(answerTo(contract, { find: find as string[] })).rejects.toThrow(
        '"find" must be a list of texts',
      )
    },
  )
})

describe('a PDF with a password', () => {
  test.each(LOCKED)('%s is read completely with each of its two', async (name, open, owner) => {
    const { allowed: _, ...unlocked } = await contentOf(sample(name.replace('-locked', '')))
    /** The program that locked the file gave its objects other numbers. */
    const withAnyId = unlocked.fields.map((field) => ({
      ...field,
      widgets: field.widgets.map((widget) => ({
        ...widget,
        widgetId: expect.stringMatching(/^\d+R$/),
      })),
    }))
    for (const password of [open, owner]) {
      const { allowed: __, ...content } = await contentOf(sample(name), { password })
      expect(content).toEqual({ ...unlocked, fields: withAnyId })
    }
  })

  test('says what it permits, and permits its owner everything', async () => {
    const [[name, open, owner]] = LOCKED as [(typeof LOCKED)[number]]
    const locked = sample(name)
    expect((await contentOf(locked, { password: open })).allowed).toEqual({
      change: false,
      annotate: false,
      copy: false,
      print: true,
    })
    expect((await contentOf(locked, { password: owner })).allowed).toEqual({
      change: true,
      annotate: true,
      copy: true,
      print: true,
    })
  })

  test.each(LOCKED)('%s is locked without it and with another one', async (name, open) => {
    const wrong = 'Aé 한글-7#pass'
    for (const password of [undefined, '']) {
      expect(await answerTo(sample(name), { password })).toEqual({
        status: 'locked',
        password: 'missing',
        reason: 'The file is protected with a password. The request has none.',
      })
    }
    for (const password of [wrong, `${open}\0`, 'a'.repeat(1_000_000)])
      expect(await answerTo(sample(name), { password })).toEqual({
        status: 'locked',
        password: 'wrong',
        reason: 'The file is protected with a password. The one in the request does not open it.',
      })
  })

  test('a password opens the file however its letters were written', async () => {
    for (const [name, password] of [
      ['contract-locked.pdf', '열려라 café'.normalize('NFD')],
      ['form-older-lock.pdf', 'pré€x'],
      ['form-older-lock.pdf', 'pré€x'.normalize('NFD')],
    ] as const)
      expect(await answerTo(sample(name), { password }), name).toMatchObject({ status: 'done' })
    const other = await answerTo(sample('form-older-lock.pdf'), { password: 'pré€y' })
    expect(other).toMatchObject({ status: 'locked', password: 'wrong' })
  })

  test('a password for a PDF without one changes nothing', async () => {
    expect(await contentOf(form, { password: 'any' })).toEqual(await contentOf(form))
  })

  test.each([
    ['form-certificate.pdf', 'The file is locked in a way that has no password'],
    ['form-attachment-locked.pdf', 'Only the files that are attached to the PDF are locked.'],
  ])('%s is not supported', async (name, reason) => {
    for (const password of [undefined, 'open'])
      expect(await answerTo(sample(name), { password })).toEqual({
        status: 'unsupported',
        edit: null,
        reason: expect.stringContaining(reason),
      })
  })
})

test.each([
  ['cut off', contract.subarray(0, 4_000)],
  ['without a page', pdfOf([])],
  ['cut off and locked', sample('contract-locked.pdf').subarray(0, 4_000)],
  ['only a header', Buffer.from('%PDF-1.7\nhello')],
])('a PDF that is %s has failed', async (_, source) => {
  expect(await answerTo(source)).toMatchObject({ status: 'failed', step: 'open' })
})

test('an archive that holds a PDF is no PDF', async () => {
  const archive = zipSync({ 'contract.pdf': [new Uint8Array(contract), { level: 0 }] })
  expect(await answerTo(archive)).toMatchObject({ status: 'unsupported' })
})

test('the PDFs of GenOffice are read', async () => {
  const fixture = (name: string) => inRepo(`apps/pdf/tests/fixtures/${name}`)
  const { pages } = await contentOf(fixture('plain-sample.pdf'))
  expect(pages[0]!.hasText).toBe(true)
})

describe('a PDF that is too large', () => {
  test('says so when PDFium has no more memory', async () => {
    const answer = await answerTo(planOf(11_000_000), { limits: { memoryMb: 6_000 } })
    expect(answer).toEqual({
      status: 'tooLarge',
      limit: 'size',
      reason: 'PDFium needed more than 2048 MB, the most that it can use.',
    })
  })

  test('says so at the limit on memory', async () => {
    const answer = await answerTo(planOf(3_000_000), { limits: { memoryMb: 300 } })
    expect(answer).toMatchObject({ status: 'tooLarge', limit: 'memory' })
  })

  test('says so at the limit on time', async () => {
    const answer = await answerTo(planOf(3_000_000), { limits: { timeMs: 300 } })
    expect(answer).toMatchObject({ status: 'tooLarge', limit: 'time' })
  })
})
