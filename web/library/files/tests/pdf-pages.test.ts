import { PDFDocument } from 'pdf-lib'
import { afterEach, describe, expect, test } from 'vitest'
import { issue, PERSON } from '../../../tests/certificates'
import { readWith, REFUSED } from '../../../tests/locked-pdfs'
import { fileWithParts, partsOf } from '../../../tests/pdf-parts'
import { signedBy } from '../../../tests/signed-pdfs'
import type { Done, Edit, PdfContent } from '../contract'
import { fill, formOf, textField, valuesOf } from './forms'
import { answerTo, edits, editingProcesses, sample } from './library'
import { done, insert, link, note, read, replace, textsOf } from './pdf-edits'
import { pdfOf, stream, text, withXfa } from './pdfs'
import { GREEN, pngOf, RED, shown } from './pictures'

const contract = fileWithParts({
  ...{ title: 'Contract', value: 'Kim', attached: 'of the contract', places: [0, 2] },
})
const annex = fileWithParts({
  ...{ title: 'Annex', value: 'Lee', attached: 'of the annex', places: [1, 0], labels: '' },
})

const append = (bytes: Uint8Array): Edit => ({ op: 'append_document', bytes })
const insertPages = (after: number | null, bytes: Uint8Array): Edit => ({
  ...{ op: 'insert_pages', after, bytes },
})
const replacePages = (pages: number[], bytes: Uint8Array): Edit => ({
  ...{ op: 'replace_pages', pages, bytes },
})
const extract = (...pages: number[]): Edit => ({ op: 'extract_pages', pages })
const remove = (pageIndex: number): Edit => ({ op: 'deletePage', pageIndex })
const inOrder = (...order: number[]): Edit => ({ op: 'setPageOrder', order })
const rotate = (dir: number, ...pages: number[]): Edit => ({ op: 'rotatePages', pages, dir })
const emptyPage = (after: number | null): Edit => ({
  ...{ op: 'insertBlankPage', after, width: 300, height: 200 },
})

const wordsOf = (content: PdfContent) => content.pages.map((_, page) => textsOf(content, page))
const pagesOf = async ({ bytes }: Done) =>
  (await partsOf(bytes)).texts.map((words) => words.split(' | ')[0])

afterEach(() => expect(editingProcesses()).toEqual([]))

describe('the pages of a second file', () => {
  test('are added with all that is theirs, and the answer has their new names', async () => {
    const answer = done(await edits(contract, append(annex)))
    const [before, second, after] = await Promise.all(
      [contract, annex, answer.bytes].map((file) => partsOf(file)),
    )
    expect(after!.texts).toEqual([...before!.texts, ...second!.texts])
    expect(after!.bookmarks).toEqual([
      ...before!.bookmarks,
      ...['Annex 1 → 3', 'Annex 2 → 4', 'Annex 3 → 5'],
    ])
    expect(after!.links).toEqual([...before!.links, '3 → 3', '3 → 4'])
    expect(after!.attachments).toEqual([
      'prices (2).csv: of the annex',
      'prices.csv: of the contract',
    ])
    expect(valuesOf(await read(answer.bytes))).toEqual({ name: 'Kim', name_2: 'Lee' })
    expect(answer.changes).toEqual(
      [3, 4, 5].map((page) => ({ edit: 0, before: null, after: { page } })),
    )
    expect(answer.renamed).toEqual([
      { edit: 0, what: 'field', before: 'name', after: 'name_2' },
      { edit: 0, what: 'destination', before: 'first', after: 'first_2' },
      { edit: 0, what: 'destination', before: 'last', after: 'last_2' },
      { edit: 0, what: 'attachment', before: 'prices.csv', after: 'prices (2).csv' },
    ])
    expect(answer.lost).toBeUndefined()
  })

  test('are added when they are read from right to left', async () => {
    const page = { drawing: `${text('A \\(1\\)', 20, 200)}${text('B', 90, 200)}` }
    const hebrew = pdfOf([page], [], '/ViewerPreferences << /Direction /R2L >>')
    expect(await edits(contract, append(hebrew))).toMatchObject({ status: 'done' })
  })

  test('are put before, between and in the place of others', async () => {
    const one = pdfOf([{}])
    const [before, between, instead] = await Promise.all(
      [insertPages(null, one), insertPages(1, one), replacePages([2, 0], one)].map(async (edit) =>
        done(await edits(contract, edit)),
      ),
    )
    expect(await pagesOf(before!)).toEqual(['', 'Contract 1', 'Contract 2', 'Contract 3'])
    expect(await pagesOf(between!)).toEqual(['Contract 1', 'Contract 2', '', 'Contract 3'])
    expect(await pagesOf(instead!)).toEqual(['', 'Contract 2'])
    expect(instead!.changes).toEqual([
      { edit: 0, before: { page: 2 }, after: null },
      { edit: 0, before: { page: 0 }, after: null },
      { edit: 0, before: null, after: { page: 0 } },
    ])
    expect(before!.renamed).toBeUndefined()
  })

  test('are refused when they can not be taken, and the edit is named', async () => {
    const answers = await Promise.all(
      [
        sample('form-locked.pdf'),
        sample('owner-password.pdf'),
        await signedBy(issue('Alice Example', null, PERSON)),
        withXfa({ makesPages: true }),
        sample('contract.pdf').subarray(0, 900),
        new TextEncoder().encode('no PDF'),
      ].map((file) => edits(contract, remove(0), append(file))),
    )
    expect(answers.map(({ status }) => status)).toEqual([
      ...['unsupported', 'unsupported', 'unsupported', 'unsupported', 'failed', 'unsupported'],
    ])
    for (const answer of answers) expect(answer).toMatchObject({ edit: 1 })
    expect(answers[0]).toMatchObject({ reason: expect.stringContaining('password') })
    expect(answers[2]).toMatchObject({ reason: expect.stringContaining('signed') })
  })
})

describe('the pages of the file', () => {
  test('are left alone with all that is theirs, and what they lose is named', async () => {
    const answer = done(await edits(contract, extract(1, 0)))
    expect(await partsOf(answer.bytes)).toMatchObject({
      texts: ['Contract 2 | Contract draft', 'Contract 1'],
      bookmarks: ['Contract 1 → 1', 'Contract 2 → 0'],
      fields: ['name = Kim on 1'],
      attachments: ['prices.csv: of the contract'],
      labels: ['ii', 'i'],
      layers: ['Contract draft: hidden'],
    })
    expect(answer.lost).toEqual([
      {
        what: 'links',
        reason: expect.stringContaining('not in the new file'),
        places: [{ page: 0, rect: [20, 50, 100, 62] }],
      },
    ])
    expect(answer.changes).toEqual([
      { edit: 0, before: { page: 0 }, after: { page: 1 } },
      { edit: 0, before: { page: 1 }, after: { page: 0 } },
      { edit: 0, before: { page: 2 }, after: null },
    ])
  })

  test('are deleted, turned and moved, and an empty one is added, in one list', async () => {
    const answer = done(
      await edits(
        contract,
        remove(1),
        inOrder(2, 1, 0),
        rotate(90, 0),
        emptyPage(0),
        insertPages(2, pdfOf([{ size: [111, 222] }])),
      ),
    )
    expect(await pagesOf(answer)).toEqual(['Contract 3', '', 'Contract 1', ''])
    const { pages } = await read(answer.bytes)
    expect(pages.map(({ box, rotation }) => [box[2], box[3], rotation])).toEqual([
      [400, 300, 0],
      [111, 222, 0],
      [400, 300, 90],
      [300, 200, 0],
    ])
    expect(answer.changes).toEqual([
      { edit: 0, before: { page: 1 }, after: null },
      { edit: 1, before: { page: 0 }, after: { page: 2 } },
      { edit: 1, before: { page: 1 }, after: null },
      { edit: 1, before: { page: 2 }, after: { page: 0 } },
      { edit: 2, before: { page: 0 }, after: { page: 2 } },
      { edit: 3, before: null, after: { page: 3 } },
      { edit: 4, before: null, after: { page: 1 } },
    ])
  })

  test('are turned back by turning on, and the rest of the file stays', async () => {
    const answer = done(await edits(contract, rotate(-90, 0, 2), rotate(180, 2)))
    const [before, after] = await Promise.all([contract, answer.bytes].map((file) => read(file)))
    expect(after!.pages.map(({ rotation }) => rotation)).toEqual([270, 0, 90])
    const upright = after!.pages.map((page) => ({ ...page, rotation: 0 }))
    expect({ ...after, pages: upright }).toEqual(before)
    expect(await partsOf(answer.bytes)).toEqual(await partsOf(contract))
  })

  test('can be some without a label', async () => {
    const cover = fileWithParts({
      ...{ title: 'Book', value: 'Kim', attached: 'of the book', places: [0, 2] },
      labels: '0 << >> 1 << /S /D >>',
    })
    const answer = done(await edits(cover, remove(2), emptyPage(0)))
    expect((await partsOf(answer.bytes)).labels).toEqual(['', '2', '1'])
  })

  test('are turned where they have other edits as well', async () => {
    const file = sample('contract.pdf')
    const before = await read(file)
    const price = 'Total price: 12,500,000 KRW'
    const answer = done(
      await edits(file, rotate(90, 0), replace(before, price, 'Total price: 1 KRW'), note('Look')),
    )
    const [page] = (await read(answer.bytes)).pages
    expect(page!.rotation).toBe(90)
    expect(page!.lines.map(({ text }) => text)).toContain('Total price: 1 KRW')
    expect(page!.annotations.map(({ text }) => text)).toContain('Look')
  })

  test('are named when all that they get is another turn', async () => {
    const { changes } = done(await edits(contract, rotate(90, 0, 2)))
    expect(changes).toEqual([0, 2].map((page) => ({ edit: 0, before: { page }, after: { page } })))
  })

  test('are changed by other edits of the same list', async () => {
    const content = await read(contract)
    const third = replace({ ...content, pages: [content.pages[2]!] }, 'Contract 3', 'The end')
    const answer = done(
      await edits(contract, third, fill('name', 'text', 'Park'), remove(1), append(annex)),
    )
    const after = await read(answer.bytes)
    expect(textsOf(after, 1)).toEqual(['The end'])
    expect(valuesOf(after)).toEqual({ name: 'Park', name_2: 'Lee' })
    expect(answer.changes[0]).toMatchObject({ edit: 0, before: { page: 2 }, after: { page: 1 } })
  })
})

describe('an edit', () => {
  test.each<[string, Edit[], object]>([
    ['of a page that another takes out', [note('x'), remove(0)], { edit: 1, earlierEdit: 0 }],
    ['of a page that is taken out already', [remove(0), insert('x')], { edit: 1, earlierEdit: 0 }],
    [
      'that opens a page that is taken out',
      [link({ destPage: 3 }), remove(2)],
      { edit: 1, earlierEdit: 0 },
    ],
    ['that takes a page out twice', [remove(1), remove(1)], { edit: 1, earlierEdit: 0 }],
    ['that gives a second order', [extract(0), inOrder(2, 1, 0)], { edit: 1, earlierEdit: 0 }],
    [
      'of a field whose last page goes',
      [fill('name', 'text', 'Park'), remove(0), remove(2)],
      { edit: 2, earlierEdit: 0 },
    ],
    ['that leaves no page', [remove(0), remove(1), remove(2)], { step: 'apply', edit: 2 }],
    ['that names a page twice', [extract(0, 0)], { edit: 0 }],
    ['that names a page that is not there', [extract(3)], { edit: 0 }],
    ['that forgets a page', [inOrder(1, 0)], { edit: 0 }],
  ])('%s is named, and nothing is written', async (_, list, named) => {
    expect(await edits(contract, ...list)).toMatchObject({
      ...{ status: 'failed', step: 'address', earlierEdit: null },
      ...named,
    })
  })
})

test('new pages stand behind those that replace a page, in whatever order the edits stand', async () => {
  const [instead, after] = ['Instead', 'After'].map((words) =>
    pdfOf([{ drawing: text(words, 20, 200) }]),
  )
  const list = [insertPages(1, after!), replacePages([1], instead!)]
  for (const given of [list, list.toReversed()])
    expect(await pagesOf(done(await edits(contract, ...given)))).toEqual([
      ...['Contract 1', 'Instead', 'After', 'Contract 3'],
    ])
})

test('a new field stands in its place on a page that is turned left', async () => {
  const field = { name: 'new', kind: 'text', pageIndex: 0, rect: [320, 60, 390, 80] }
  const list = [rotate(-90, 0), { op: 'addFormField', field }]
  const { fields } = await read(done(await edits(contract, ...list)).bytes)
  expect(fields.find(({ place }) => place.field === 'new')!.widgets).toEqual([
    expect.objectContaining({ place: { page: 0, rect: field.rect } }),
  ])
})

test('the change of the bookmarks names the place that they have in the new file', async () => {
  const list = [
    insertPages(null, annex),
    { op: 'setOutline', outline: [{ title: 'Mine', pageIndex: 0, top: null, children: [] }] },
  ]
  const { changes } = done(await edits(contract, ...list))
  expect(changes.at(-1)).toMatchObject({ edit: 1, after: { bookmark: [3] } })
})

test('forms that were filled in several times and joined can be taken apart', async () => {
  const filled = (page: number, value: string, isAgreed: boolean) => [
    `<< /Type /Annot /Subtype /Widget /FT /Tx /T (name) /V (${value}) /Rect [20 100 200 120] /P ${page} 0 R >>`,
    `<< /Type /Annot /Subtype /Widget /FT /Btn /T (agree) /V /${isAgreed ? 'Yes' : 'Off'} /AS /${isAgreed ? 'Yes' : 'Off'}
        /Rect [20 60 40 80] /P ${page} 0 R /AP << /N << /Yes 104 0 R /Off 104 0 R >> >> >>`,
  ]
  const file = pdfOf(
    [{ entries: '/Annots [100 0 R 101 0 R]' }, { entries: '/Annots [102 0 R 103 0 R]' }],
    [
      ...[...filled(3, 'Kim', true), ...filled(5, 'Lee', false)],
      stream('', '/Type /XObject /Subtype /Form /BBox [0 0 20 20]'),
    ],
    '/AcroForm << /Fields [100 0 R 101 0 R 102 0 R 103 0 R] /DA (/Helv 12 Tf 0 g) >>',
  )
  const valuesAfter = async (edit: Edit) =>
    valuesOf(await read(done(await edits(file, edit)).bytes))
  expect(await valuesAfter(extract(0))).toEqual({ name: 'Kim', agree: true })
  expect(await valuesAfter(extract(1))).toEqual({ name: 'Lee', agree: false })
})

test('the buttons of a group can change places with their pages', async () => {
  const document = await PDFDocument.create()
  const group = document.getForm().createRadioGroup('plan')
  for (const option of ['basic', 'gold']) group.addOptionToPage(option, document.addPage())
  group.select('gold')
  const { bytes } = done(await edits(await document.save(), inOrder(1, 0)))
  expect(valuesOf(await read(bytes))).toEqual({ plan: 'gold' })
})

test('a date field of a second file comes without its scripts, and they are named', async () => {
  const script = 'AFDate_FormatEx\\("yyyy-mm-dd"\\); app.beep\\(\\);'
  const dated = formOf([textField('day', `/AA << /F << /S /JavaScript /JS (${script}) >> >>`)])
  const answer = done(await edits(contract, append(dated)))
  expect(answer.lost?.map(({ what }) => what)).toEqual(['scripts'])
  expect(valuesOf(await read(answer.bytes))).toHaveProperty('day')
})

test('a sum on a page that goes is not named', async () => {
  const widget = (name: string, page: number, more = '') =>
    `<< /Subtype /Widget /FT /Tx /T (${name}) /P ${page} 0 R /Rect [9 9 90 30] ${more} >>`
  const sum = 'AFSimple_Calculate\\("SUM", ["count"]\\);'
  const bill = pdfOf(
    [{ entries: '/Annots [100 0 R]' }, { entries: '/Annots [101 0 R]' }],
    [
      widget('count', 3),
      widget('total', 5, `/V (1) /AA << /C << /S /JavaScript /JS (${sum}) >> >>`),
    ],
    '/AcroForm << /Fields [100 0 R 101 0 R] /CO [101 0 R] /DA (/Helv 12 Tf 0 g) >>',
  )
  const five = fill('count', 'text', '5')
  expect(done(await edits(bill, five)).lost?.map(({ what }) => what)).toEqual(['calculation'])
  expect(done(await edits(bill, five, remove(1))).lost).toBeUndefined()
})

test('a button is chosen when its page stays, and not when it goes', async () => {
  const document = await PDFDocument.create()
  const group = document.getForm().createRadioGroup('plan')
  for (const option of ['basic', 'gold']) group.addOptionToPage(option, document.addPage())
  const file = await document.save()
  const choose = fill('plan', 'radio', 'gold')
  expect(valuesOf(await read(done(await edits(file, choose, remove(0))).bytes))).toEqual({
    plan: 'gold',
  })
  const named = { status: 'failed', step: 'address', edit: 1, earlierEdit: 0 }
  expect(await edits(file, choose, remove(1))).toMatchObject(named)
  expect(await edits(file, remove(1), choose)).toMatchObject(named)
})

describe('pictures and the pages that they are on', () => {
  const place = [100, 100, 150, 200] as const
  const picture = (pageIndex: number): Edit => ({
    op: 'addImageEdit',
    input: {
      ...{ kind: 'insertImage', pageIndex, rect: place, layer: 'aboveText' },
      image: pngOf([[RED, GREEN]]),
    },
  })
  const seal = (pageIndex: number): Edit => ({
    ...{ op: 'addSeal', seal: { image: pngOf([[RED]]), widthMm: 20, pageIndex, center: [60, 60] } },
  })
  const watermark: Edit = {
    ...{ op: 'setStamps', cfg: { wm: { text: 'DRAFT' }, hf: { pageNumber: true } } },
  }
  const pages = pdfOf([{}, {}, { drawing: text('Last', 200, 250) }])

  test('go along when the pages change their order', async () => {
    const answer = done(await edits(pages, picture(2), inOrder(2, 0, 1), seal(1)))
    const { pages: now } = await read(answer.bytes)
    expect(now.map(({ pictures, annotations }) => [pictures.length, annotations.length])).toEqual([
      [1, 0],
      [0, 0],
      [0, 1],
    ])
    expect(answer.changes).toEqual([
      { edit: 0, before: null, after: { page: 0, rect: place } },
      ...[1, 2, 0].map((now, page) => ({ edit: 1, before: { page }, after: { page: now } })),
      { edit: 2, before: null, after: now[2]!.annotations[0]!.place },
    ])
    const first = await shown(answer.bytes)
    expect(first.color(110, 150)).toEqual(RED)
    expect(first.color(140, 150)).toEqual(GREEN)
  })

  test('are changed on a page that is turned, and turn with it', async () => {
    const withOne = done(await edits(pages, picture(2))).bytes
    const there = [200, 20, 250, 120]
    const move: Edit = {
      ...{ op: 'addImageEdit' },
      input: { kind: 'transformImage', pageIndex: 2, oldRect: place, rect: there },
    }
    const answer = done(await edits(withOne, rotate(90, 2), move, remove(0)))
    expect(answer.changes).toContainEqual({
      edit: 1,
      before: { page: 2, rect: place },
      after: { page: 1, rect: there },
    })
    expect((await read(answer.bytes)).pages[1]).toMatchObject({ rotation: 90 })
    const { color } = await shown(answer.bytes, 1)
    expect(color(70, 188)).toEqual(RED)
    expect(color(70, 162)).toEqual(GREEN)
  })

  test('are not put on a page that goes', async () => {
    for (const edit of [picture(1), seal(1)])
      expect(await edits(pages, edit, remove(1))).toMatchObject({
        ...{ status: 'failed', edit: 1 },
        reason: expect.stringContaining('Edit 0 needs page 1, which this edit takes out.'),
      })
  })

  test('a watermark and page numbers turn with a page', async () => {
    const { bytes } = done(await edits(pages, watermark, rotate(90, 0)))
    expect((await read(bytes)).pages.map(({ pictures }) => pictures.length)).toEqual([2, 2, 2])
  })

  test.each([
    ['taken out', remove(1)],
    ['sorted', inOrder(1, 0, 2)],
    ['added', append(annex)],
  ])('a watermark and page numbers are not set while pages are %s', async (_, change) => {
    for (const list of [
      [watermark, change],
      [change, watermark],
    ])
      expect(await edits(pages, ...list)).toMatchObject({
        ...{ status: 'failed', step: 'address', edit: 1 },
        reason: expect.stringContaining('Change the pages first'),
      })
  })
})

test('a locked file stays locked in the same way', async () => {
  const source = sample('form-lock-aes-256.pdf')
  const { rights } = (await readWith(source, 'open')) as { rights: unknown }
  const before = await read(source, 'open')
  const { bytes } = done(
    await answerTo({ request: { source, password: 'open', edits: [append(annex)] } }),
  )
  expect(await readWith(bytes)).toBe(REFUSED)
  expect(await readWith(bytes, 'other')).toBe(REFUSED)
  for (const password of ['open', 'owner'])
    expect(await readWith(bytes, password)).toMatchObject({ pages: before.pages.length + 3 })
  expect(await readWith(bytes, 'open')).toMatchObject({ rights })
})

describe('the password that a list sets or removes', () => {
  const protect: Edit = { op: 'setProtection', userPassword: 'new', ownerPassword: 'of the owner' }

  test.each<[string, Edit[]]>([
    ['alone', [extract(1, 0), protect]],
    ['and another edit', [protect, note('Seen', { pageIndex: 1 }), extract(1, 0)]],
    ['and pages of another file', [remove(2), protect, append(annex), remove(0)]],
  ])('locks the file with the pages that stay, %s', async (_, list) => {
    const [open, answer] = await Promise.all([
      edits(contract, ...list.filter((edit) => edit !== protect)),
      edits(contract, ...list),
    ])
    const { bytes } = done(answer)
    expect(await readWith(bytes)).toBe(REFUSED)
    const pages = (await pagesOf(done(open))).length
    for (const password of ['new', 'of the owner'])
      expect(await readWith(bytes, password)).toMatchObject({ pages })
    expect(wordsOf(await read(bytes, 'new'))).toEqual(wordsOf(await read(done(open).bytes)))
  })

  test('takes the place of the one that the file had, or leaves none', async () => {
    const source = sample('form-lock-aes-256.pdf')
    const as = (password: string, ...list: Edit[]) =>
      answerTo({ request: { source, password, edits: list } })
    const changed = done(await as('owner', append(annex), protect)).bytes
    const { pages } = await read(source, 'open')
    for (const password of [undefined, 'open', 'owner'])
      expect(await readWith(changed, password)).toBe(REFUSED)
    expect(await readWith(changed, 'new')).toMatchObject({ pages: pages.length + 3 })
    const opened = done(await as('owner', append(annex), { op: 'removeProtection' })).bytes
    expect(await readWith(opened)).toMatchObject({ pages: pages.length + 3 })
    expect(await as('open', append(annex), protect)).toMatchObject({
      ...{ status: 'locked', password: 'owner' },
    })
  })
})

test('a page is cropped and turned, and the pages change their order, in one list', async () => {
  const crop: Edit = { op: 'cropPages', rect: [10, 20, 200, 250], pages: [0] }
  const answer = done(await edits(contract, crop, rotate(90, 0), inOrder(2, 1, 0)))
  const [first, , last] = (await read(answer.bytes)).pages
  expect(last).toMatchObject({ box: [10, 20, 200, 250], rotation: 90 })
  expect(first).toMatchObject({ box: (await read(contract)).pages[2]!.box, rotation: 0 })
  expect(answer.changes).toContainEqual({
    ...{ edit: 0, before: { page: 0, rect: (await read(contract)).pages[0]!.box } },
    after: { page: 2, rect: [10, 20, 200, 250] },
  })
})

test.each<Edit>([
  { op: 'setPageSize', size: 'A5' },
  { op: 'mergePages', perSheet: 2 },
  { op: 'splitPages', perPage: 2 },
  { op: 'reduceFileSize' },
])('$op does not go with a change of the pages, in either order', async (alone) => {
  const answers = await Promise.all([
    edits(contract, remove(0), alone),
    edits(contract, alone, remove(0)),
  ])
  expect(answers).toMatchObject([
    { status: 'failed', step: 'address', edit: 1, earlierEdit: 0 },
    { status: 'failed', step: 'address', edit: 0, earlierEdit: null },
  ])
  for (const answer of answers)
    expect(answer).toMatchObject({ reason: expect.stringContaining('stands alone in its list') })
})

test('a file that forbids changes is arranged by its owner alone', async () => {
  const source = sample('contract-locked.pdf')
  const answer = (password: string) =>
    answerTo({ request: { source, password, edits: [rotate(90, 0)] } })
  expect(await answer('열려라 café')).toMatchObject({ status: 'locked', password: 'owner' })
  expect(await answer('owner')).toMatchObject({ status: 'done' })
})

test('a signed file is not taken apart', async () => {
  const signed = await signedBy(issue('Alice Example', null, PERSON))
  expect(await edits(signed, append(annex))).toMatchObject({ status: 'signed' })
})
