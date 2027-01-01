import { afterEach, describe, expect, test } from 'vitest'
import { issue, PERSON } from '../../../tests/certificates'
import { readWith, REFUSED, withAttachment } from '../../../tests/locked-pdfs'
import { everythingIn, NAME, named } from '../../../tests/redacted-pdfs'
import { signedBy } from '../../../tests/signed-pdfs'
import type { Capabilities, Edit, PagePlace, PdfContent, PdfRect, ReadAnswer } from '../contract'
import { valuesOf } from './forms'
import { answerTo, edits, editingProcesses, run, sample } from './library'
import { done, note, read, textsOf } from './pdf-edits'
import { onCalibratedGrey, pdfOf, stream, text, withTags } from './pdfs'

const contract = sample('contract.pdf')
const form = sample('form.pdf')

type Area = Required<PagePlace>
type PdfMatch = NonNullable<PdfContent['matches']>[number]
type Options = { elsewhere?: 'refuse' | 'keep'; unreadableFiles?: 'refuse' | 'drop' | 'keep' }

const redact = (areas: readonly PagePlace[], options: Options = {}): Edit => ({
  ...{ op: 'redact', areas: areas as Area[], ...options },
})
const area = (page: number, ...rect: PdfRect): Area => ({ page, rect })

async function find(source: Uint8Array, words: string, password?: string): Promise<PdfMatch[]> {
  const { answer } = await run({
    request: { source, password, find: [words] } as never,
    call: 'library.read(request)',
  })
  const read = answer as unknown as ReadAnswer
  if (read.status !== 'done' || read.format !== 'pdf') throw new Error(JSON.stringify(read))
  return [...read.content.matches!]
}
const placesOf = (matches: readonly PdfMatch[]) => matches.flatMap(({ places }) => places)

const lettersOf = (content: PdfContent, page = 0) =>
  textsOf(content, page).join('').replaceAll(/\s/g, '')

const withoutLines = ({ pages }: PdfContent) => pages.map(({ lines: _, ...page }) => page)

afterEach(() => expect(editingProcesses()).toEqual([]))

describe('the places that `find` gives', () => {
  const twice = pdfOf([{ drawing: text('Ann and Anna, Ann.', 20, 200) }])
  const inKerning = pdfOf([
    { drawing: 'BT /F 12 Tf 20 200 Td [(To A) 80 (V) 80 (A) 80 (T) 60 (AR now)] TJ ET' },
  ])
  const inFractions = pdfOf([
    {
      drawing: `BT /F 12 Tf 20 200 Td [${[...'Applicant HONGKILDONG approved'].map((letter) => `(${letter}) -0.65`).join(' ')}] TJ ET`,
    },
  ])
  const underAnotherText = pdfOf([
    {
      drawing: `/Span << /ActualText (Mill Lane) >> BDC ${text('Mill', 20, 200)}${text('Lane', 90, 200)} EMC`,
    },
  ])
  test.each<[string, Uint8Array, words: string, match: number, left: string]>([
    ['a word of a Korean word', contract, '계약', 1, '제1조(목적)이은갑이을에게'],
    ['a word before its particle', contract, '대금', 0, '안에을지급하고'],
    ['the first of two on a line', twice, 'Ann', 0, 'andAnna,Ann.'],
    ['a part of a longer word', twice, 'Ann', 1, 'Annanda,Ann.'],
    ['the last of two on a line', twice, 'Ann', 2, 'AnnandAnna,.'],
    ['letters that stand close', inKerning, 'AVATAR', 0, 'Tonow'],
    ['a word set in fractions of a point', inFractions, 'approved', 0, 'ApplicantHONGKILDONG'],
    ['a word with another text for readers', underAnotherText, 'Lane', 0, 'Mill'],
    ['a word of another language', sample('guide.pdf'), 'weeks', 0, 'eachsackwithineight.'],
  ])('take %s out, and nothing beside it', async (_, source, words, match, left) => {
    const { places } = (await find(source, words))[match]!
    const answer = done(await edits(source, redact(places, { elsewhere: 'keep' })))
    const [before, after] = [await read(source), await read(answer.bytes)]
    const page = places[0]!.page
    expect(lettersOf(after, page)).toContain(left)
    expect(lettersOf(after, page)).toHaveLength(lettersOf(before, page).length - words.length)
    expect(withoutLines(after)).toEqual(withoutLines(before))
  })
})

describe('words that also stand elsewhere on the pages', () => {
  const letter = pdfOf([
    { drawing: `${text(`Paid to ${NAME}`, 20, 200)}${text('in May', 20, 180)}` },
    { drawing: `${text('Signed', 20, 200)}${text(NAME, 20, 100)}` },
  ])

  test('are refused with their places, and go when these are added', async () => {
    const [first, second] = await find(letter, NAME)
    const refusal = await edits(letter, redact(first!.places))
    expect(refusal).toMatchObject({ status: 'failed', step: 'apply', edit: 0 })
    const places = refusal.status === 'failed' ? (refusal.places as Area[]) : []
    expect(places.map(({ page }) => page)).toEqual([1])
    expect(places[0]!.rect[0]).toBeCloseTo(second!.places[0]!.rect[0], 1)

    const areas = [...first!.places, ...places]
    const answer = done(await edits(letter, redact(areas)))
    expect(answer.changes).toEqual(areas.map((each) => ({ edit: 0, before: each, after: each })))
    expect(answer.stillShown).toBeUndefined()
    expect(await everythingIn(answer.bytes)).not.toMatch(/Harriet|Blackwood/)
    const after = await read(answer.bytes)
    expect([textsOf(after, 0), textsOf(after, 1)]).toEqual([['Paid to', 'in May'], ['Signed']])
  })

  test('stay when they shall, and are named in the answer', async () => {
    const [first, second] = await find(letter, NAME)
    const { bytes, stillShown } = done(
      await edits(letter, redact(first!.places, { elsewhere: 'keep' })),
    )
    expect(stillShown!.map(({ places }) => places.map(({ page }) => page))).toContainEqual([1])
    expect(stillShown!.map((each) => each.text).join()).toContain('Harriet')
    expect(await find(bytes, NAME)).toEqual([second])
  })
})

test('letters that the file does not name are refused, or listed without a text', async () => {
  const source = pdfOf(
    [
      { drawing: text(NAME, 20, 200) },
      { drawing: 'BT /U 12 Tf 20 100 Td (ABCDEFG) Tj ET', fonts: '/U 100 0 R' },
    ],
    [
      `<< /Type /Font /Subtype /Type3 /FontBBox [0 0 700 700] /FontMatrix [0.001 0 0 0.001 0 0] /FirstChar 65 /LastChar 71 /Widths [${'600 '.repeat(7)}] /Resources << >> /Encoding << /Differences [65 ${'/sign '.repeat(7)}] >> /CharProcs << /sign 101 0 R >> >>`,
      stream('600 0 0 0 500 700 d1 0 0 500 700 re f'),
    ],
  )
  const { places } = (await find(source, NAME))[0]!
  const there = [{ page: 1, rect: expect.any(Array) as PdfRect }]
  expect(await edits(source, redact(places))).toMatchObject({ status: 'failed', places: there })
  const { stillShown } = done(await edits(source, redact(places, { elsewhere: 'keep' })))
  expect(stillShown).toEqual([{ text: null, places: there }])
})

test('the rest of the file says nothing of the removed words, and each change is named', async () => {
  const source = await named()
  const answer = done(
    await edits(source, redact(placesOf(await find(source, NAME)).filter(({ page }) => !page))),
  )
  expect(await everythingIn(answer.bytes)).not.toMatch(/Harriet|Blackwood/i)
  const [before, after] = [await read(source), await read(answer.bytes)]
  expect(textsOf(after, 0)).toEqual(['Paid to', 'in May, 48,500 won.'])
  expect(textsOf(after, 1)).toEqual(textsOf(before, 1))
  expect(after.properties).toMatchObject({ subject: 'Payment' })
  const changed = answer.changes.map((change) => change.before)
  expect(changed).toContainEqual({ property: 'title' })
  expect(changed).toContainEqual({ bookmark: [0] })
  expect(changed).toContainEqual(before.attachments[0]!.place)
  expect(changed).toContainEqual(before.fields[0]!.place)
  expect(answer.changes.every(({ edit }) => edit === 0)).toBe(true)
})

test('a field under an area goes with its value, and the others keep theirs', async () => {
  const before = await read(form)
  const field = before.fields.find(({ place }) => place.field === 'name')!
  const answer = done(await edits(form, redact(field.widgets.map(({ place }) => place))))
  const { name: _, ...others } = valuesOf(before)
  expect(valuesOf(await read(answer.bytes))).toEqual(others)
  expect(await everythingIn(answer.bytes)).not.toMatch(/홍길동|Hong/)
})

test('a field that shows the removed words is refused by its place, and goes when it is added', async () => {
  const widget = (name: string, value: string, rect: string) =>
    `<< /Type /Annot /Subtype /Widget /FT /Tx /T (${name}) /V (${value}) /Rect [${rect}] /P 3 0 R /F 4 >>`
  const source = pdfOf(
    [{ drawing: text(NAME, 20, 200), entries: '/Annots [100 0 R 101 0 R]' }],
    [widget('payee', NAME, '20 100 180 120'), widget('city', 'Leeds', '20 60 180 80')],
    '/AcroForm << /Fields [100 0 R 101 0 R] /DA (/F 12 Tf 0 g) >>',
  )
  const { places } = (await find(source, NAME))[0]!
  const payee = area(0, 20, 100, 180, 120)
  expect(await edits(source, redact(places))).toMatchObject({ status: 'failed', places: [payee] })
  const kept = done(await edits(source, redact(places, { elsewhere: 'keep' })))
  expect(kept.stillShown).toEqual([{ text: NAME, places: [payee] }])
  expect(valuesOf(await read(kept.bytes))).toEqual({ payee: NAME, city: 'Leeds' })

  const { bytes } = done(await edits(source, redact([...places, payee])))
  expect(valuesOf(await read(bytes))).toEqual({ city: 'Leeds' })
  expect(await everythingIn(bytes)).not.toMatch(/Harriet|Blackwood/)
})

test('a field whose script holds the removed words keeps its value, and calculates no more', async () => {
  const source = pdfOf(
    [{ drawing: text(NAME, 20, 200), entries: '/Annots [100 0 R]' }],
    [
      `<< /Type /Annot /Subtype /Widget /FT /Tx /T (sum) /V (12) /Rect [20 100 180 120] /P 3 0 R /F 4 /AA << /C << /S /JavaScript /JS (event.value = "${NAME}") >> >> >>`,
    ],
    '/AcroForm << /Fields [100 0 R] /DA (/F 12 Tf 0 g) >>',
  )
  const { places } = (await find(source, NAME))[0]!
  const { bytes } = done(await edits(source, redact(places)))
  expect((await read(source)).fields).toMatchObject([{ value: '12', isCalculated: true }])
  const [field] = (await read(bytes)).fields
  expect(field).toMatchObject({ value: '12' })
  expect(field).not.toHaveProperty('isCalculated')
  expect(await everythingIn(bytes)).not.toContain('Harriet')
})

test('a choice that the removed words name stays the one that is chosen', async () => {
  const choice = (value: string, left: number, state: string) =>
    `<< /Type /Annot /Subtype /Widget /Parent 100 0 R /Rect [${left} 100 ${left + 20} 120] /P 3 0 R /F 4 /AS /${state} /AP << /N << /${value} 103 0 R /Off 103 0 R >> >> >>`
  const source = pdfOf(
    [{ drawing: text(NAME, 20, 200), entries: '/Annots [101 0 R 102 0 R]' }],
    [
      '<< /FT /Btn /Ff 49152 /T (payee) /V /Harriet /Kids [101 0 R 102 0 R] >>',
      choice('Harriet', 20, 'Harriet'),
      choice('Leeds', 60, 'Off'),
      stream('0 0 20 20 re S', '/Type /XObject /Subtype /Form /BBox [0 0 20 20]'),
    ],
    '/AcroForm << /Fields [100 0 R] >>',
  )
  const { places } = (await find(source, NAME))[0]!
  const answer = done(await edits(source, redact(places)))
  expect(valuesOf(await read(answer.bytes))).toEqual({ payee: '***' })
  const payee = { field: 'payee' }
  expect(answer.changes).toContainEqual({ edit: 0, before: payee, after: payee })
})

test('a field of which one place is under an area, and whose text for readers has the words, keeps the other', async () => {
  const place = (bottom: number) =>
    `<< /Type /Annot /Subtype /Widget /Parent 100 0 R /Rect [20 ${bottom} 40 ${bottom + 20}] /P 3 0 R /F 4 /AS /Off /AP << /N << /Yes 103 0 R /Off 103 0 R >> >> >>`
  const source = pdfOf(
    [{ drawing: text(NAME, 20, 200), entries: '/Annots [101 0 R 102 0 R]' }],
    [
      `<< /FT /Btn /Ff 49152 /T (payee) /TU (Payee ${NAME}) /Kids [101 0 R 102 0 R] >>`,
      ...[place(100), place(60)],
      stream('0 0 20 20 re S', '/Type /XObject /Subtype /Form /BBox [0 0 20 20]'),
    ],
    '/AcroForm << /Fields [100 0 R] >>',
  )
  const { places } = (await find(source, NAME))[0]!
  const answer = done(await edits(source, redact([...places, area(0, 20, 60, 40, 80)])))
  const [payee] = (await read(answer.bytes)).fields
  expect(payee!.widgets.map((widget) => widget.place)).toEqual([area(0, 20, 100, 40, 120)])
})

test('a link and a note are told from what starts at the same corner', async () => {
  const at = (rect: string, more: string) => `<< /Type /Annot /Rect [${rect}] /F 4 ${more} >>`
  const source = pdfOf(
    [{ drawing: text(NAME, 20, 200), entries: '/Annots [100 0 R 101 0 R 102 0 R]' }],
    [
      at('20 20 120 90', '/Subtype /Square /Contents (A box)'),
      at('20 20 60 32', '/Subtype /Link /A << /S /URI /URI (https://a.example/harriet) >>'),
      at('200 20 240 60', `/Subtype /Text /Contents (Ask ${NAME})`),
    ],
  )
  const { places } = (await find(source, NAME))[0]!
  const answer = done(await edits(source, redact(places)))
  const [page] = (await read(answer.bytes)).pages
  expect(page!.links).toEqual([])
  expect(page!.annotations.map((annotation) => annotation.text)).toEqual(['A box', 'Ask ■■■'])
})

test('a file that is attached twice goes from the list and from the page', async () => {
  const source = pdfOf(
    [{ drawing: text(NAME, 20, 200), entries: '/Annots [101 0 R 102 0 R]' }],
    [
      '<< /Type /Filespec /F (note.txt) /UF (note.txt) /EF << /F 103 0 R >> >>',
      ...[20, 60].map(
        (left) =>
          `<< /Type /Annot /Subtype /FileAttachment /Rect [${left} 20 ${left + 20} 40] /F 4 /FS 100 0 R >>`,
      ),
      stream(`For ${NAME}`, '/Type /EmbeddedFile'),
    ],
    '/Names << /EmbeddedFiles << /Names [(note.txt) 100 0 R] >> >>',
  )
  const { places } = (await find(source, NAME))[0]!
  const { bytes, changes } = done(await edits(source, redact(places)))
  const { attachments, pages } = await read(bytes)
  expect([attachments, pages[0]!.annotations]).toEqual([[], []])
  expect(changes.filter(({ after }) => !after)).toHaveLength(3)
})

test('attached files whose names have the words get names that tell them apart', async () => {
  const names = ['blackwood.csv', 'harriet.csv']
  const source = pdfOf(
    [{ drawing: text(NAME, 20, 200) }],
    [
      ...names.map(
        (name, index) =>
          `<< /Type /Filespec /F (${name}) /UF (${name}) /EF << /F ${102 + index} 0 R >> >>`,
      ),
      ...names.map((_, index) => stream(`file ${index}`, '/Type /EmbeddedFile')),
    ],
    `/Names << /EmbeddedFiles << /Names [(${names[0]}) 100 0 R (${names[1]}) 101 0 R] >> >>`,
  )
  const { places } = (await find(source, NAME))[0]!
  const { bytes } = done(await edits(source, redact(places)))
  const { attachments } = await read(bytes)
  expect(attachments.map(({ place }) => place.attachment).sort()).toEqual([
    '■■■ (2).csv',
    '■■■.csv',
  ])
})

test('an attached file goes with the comment that holds it, and with the answers to that', async () => {
  const comment = (kind: string, left: number, more: string) =>
    `<< /Type /Annot /Subtype /${kind} /Rect [${left} 20 ${left + 20} 40] /F 4 ${more} >>`
  const source = pdfOf(
    [{ drawing: text(NAME, 20, 200), entries: '/Annots [100 0 R 101 0 R 102 0 R]' }],
    [
      comment('FileAttachment', 20, '/Contents (See this) /FS 103 0 R'),
      comment('Text', 60, '/Contents (Is this right?) /IRT 100 0 R'),
      comment('Text', 100, '/Contents (Another one)'),
      '<< /Type /Filespec /F (note.txt) /EF << /F 104 0 R >> >>',
      stream(`For ${NAME}`, '/Type /EmbeddedFile'),
    ],
  )
  const { places } = (await find(source, NAME))[0]!
  const { annotations } = (await read(done(await edits(source, redact(places))).bytes)).pages[0]!
  expect(annotations.map((annotation) => annotation.text)).toEqual(['Another one'])
})

describe('an attached file that can not be looked into', () => {
  const withUnreadable = async () => (await withAttachment('\0\x01\x02 no text')).save()
  const place = area(0, 20, 257, 52, 270)
  const answerWith = async (options: Options) =>
    edits(await withUnreadable(), redact([place], options))

  test('is refused by name', async () => {
    expect(await answerWith({})).toMatchObject({
      ...{ status: 'failed', step: 'apply', places: [{ attachment: expect.anything() }] },
    })
  })

  test('is taken out or kept when the edit says so', async () => {
    const [dropped, kept] = [
      done(await answerWith({ unreadableFiles: 'drop' })),
      done(await answerWith({ unreadableFiles: 'keep' })),
    ]
    const before = await read(await withUnreadable())
    expect((await read(dropped.bytes)).attachments).toEqual([])
    expect(dropped.changes).toContainEqual({
      ...{ edit: 0, before: before.attachments[0]!.place, after: null },
    })
    expect((await read(kept.bytes)).attachments).toEqual(before.attachments)
    expect(kept.changes).not.toContainEqual(
      expect.objectContaining({ before: before.attachments[0]!.place }),
    )
  })
})

describe('is refused, and nothing is written', () => {
  const place = area(0, 62, 751, 217, 773)

  test.each<[string, Edit[], named: number]>([
    ['before another edit', [redact([place]), note('Seen')], 0],
    ['after another edit', [note('Seen'), redact([place])], 1],
    ['beside a second one', [redact([place]), redact([place])], 0],
  ])('%s', async (_, list, edit) => {
    expect(await edits(contract, ...list)).toMatchObject({
      ...{ status: 'failed', step: 'address', edit, reason: expect.stringContaining('alone') },
    })
  })

  test.each<[string, Area, reason: string]>([
    ['an empty area', area(0, 300, 300, 400, 320), 'holds nothing'],
    ['a page that is not there', area(9, 62, 751, 217, 773), 'no page 9'],
    ['an area that is turned over', area(0, 217, 751, 62, 773), '62'],
    ['an area outside of the page', area(0, 900, 751, 950, 773), 'outside of page 0'],
  ])('with %s, which is named', async (_, wrong, reason) => {
    expect(await edits(contract, redact([place, wrong]))).toMatchObject({
      ...{ status: 'failed', step: 'address', edit: 0, places: [wrong] },
      reason: expect.stringContaining(reason),
    })
  })

  test.each<[string, Edit, name: string]>([
    ['without an area', redact([]), '"areas"'],
    ['with another word than it takes', redact([place], { elsewhere: 'no' as never }), 'elsewhere'],
  ])('%s', async (_, wrong, name) => {
    expect(await edits(contract, wrong)).toMatchObject({
      ...{ status: 'failed', step: 'apply', edit: 0, reason: expect.stringContaining(name) },
    })
  })

  test('when something beside the areas would become another one', async () => {
    const source = onCalibratedGrey()
    expect(await edits(source, redact(placesOf(await find(source, 'Total'))))).toMatchObject({
      ...{ status: 'failed', step: 'check', edit: 0, places: [{ page: 0 }] },
    })
  })

  test.each([false, true])(
    'when the file is signed, and changes after signing are allowed: %s',
    async (allowChangeAfterSigning) => {
      const source = await signedBy(issue('Alice Example', null, PERSON))
      const list = [redact([area(0, 38, 195, 230, 220)])]
      const request = { source, edits: list, allowChangeAfterSigning }
      expect(await answerTo({ request })).toMatchObject({ status: 'signed', canBeAllowed: false })
    },
  )

  test('without the password of the owner, when the file forbids changes', async () => {
    const source = sample('contract-locked.pdf')
    const list = [redact([place], { elsewhere: 'keep' })]
    const answer = (password: string) => answerTo({ request: { source, password, edits: list } })
    expect(await answer('열려라 café')).toMatchObject({ status: 'locked', password: 'owner' })
    expect(await answer('owner')).toMatchObject({ status: 'done' })
  })
})

test('a locked file stays locked in the same way', async () => {
  const source = sample('form-lock-aes-256.pdf')
  const { rights } = (await readWith(source, 'open')) as { rights: unknown }
  const [match] = await find(source, 'Name', 'open')
  const { bytes } = done(
    await answerTo({
      request: { source, password: 'open', edits: [redact(match!.places)] },
    }),
  )
  expect(await readWith(bytes)).toBe(REFUSED)
  expect(await readWith(bytes, 'other')).toBe(REFUSED)
  for (const password of ['open', 'owner'])
    expect(await readWith(bytes, password)).toMatchObject({
      text: expect.not.stringContaining('Name'),
    })
  expect(await readWith(bytes, 'open')).toMatchObject({ rights })
})

test('the text beside an area keeps its tags for screen readers', async () => {
  const source = withTags()
  const { bytes, lost } = done(
    await edits(source, redact((await find(source, 'first'))[0]!.places)),
  )
  expect(lost).toBeUndefined()
  expect(await everythingIn(bytes)).toMatch(/\/P <<\/MCID 0>> BDC[^]+\/P <<\/MCID 1>> BDC/)
})

test('`capabilities` says what it takes, and that it stands alone', async () => {
  const { answer } = await run({
    request: { source: form, edits: [] },
    call: 'library.capabilities()',
  })
  const { pdf } = answer as unknown as Capabilities
  expect(pdf.find(({ op }) => op === 'redact')).toMatchObject({
    supported: true,
    usage: expect.stringContaining('unreadableFiles'),
    limits: expect.stringContaining('alone'),
  })
})
