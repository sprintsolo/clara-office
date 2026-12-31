import {
  decodePDFRawStream,
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFNull,
  PDFRawStream,
  PDFRef,
} from 'pdf-lib'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { describe, expect, test } from 'vitest'
import { readStaticFormFills } from '../../apps/pdf/src/main/save-pdf'
import { pdfOf, stream, text, withTags, withXfa } from '../library/files/tests/pdfs'
import { composePdf, PagesMadeByXfa, type PagePick } from '../pdf/compose'
import { readPdfSignatures } from '../pdf/signatures'
import { AUTHORITY, issue, PERSON } from './certificates'
import { asksForAppearances } from './pdf-fields'
import { fileWithParts, partsOf } from './pdf-parts'
import { contract as unsigned, signedBy } from './signed-pdfs'

const contract = fileWithParts({
  ...{ title: 'Contract', value: 'Kim', attached: 'of the contract', places: [0, 2] },
})
const annex = fileWithParts({
  ...{ title: 'Annex', value: 'Lee', attached: 'of the annex', places: [1, 0], labels: '' },
})

const of = (input: number, ...pages: number[]): PagePick[] => pages.map((page) => ({ input, page }))
const CONTRACT = of(0, 0, 1, 2)
const ANNEX = of(1, 0, 1, 2)

async function writtenIn(file: Uint8Array): Promise<string> {
  const { context } = await PDFDocument.load(file, { updateMetadata: false })
  return context
    .enumerateIndirectObjects()
    .map(([, object]) =>
      object instanceof PDFRawStream
        ? `${object.dict} ${Buffer.from(decodePDFRawStream(object).decode()).toString('latin1')}`
        : String(object),
    )
    .join('\n')
}

describe('two files with the same names in one', () => {
  test('keep what belongs to their pages, and tell which names are other ones now', async () => {
    const { bytes, renamed, lost } = await composePdf([contract, annex], [...CONTRACT, ...ANNEX])
    expect(await partsOf(bytes)).toEqual({
      texts: [
        ...['Contract 1', 'Contract 2 | Contract draft', 'Contract 3'],
        ...['Annex 1', 'Annex 2 | Annex draft', 'Annex 3'],
      ],
      bookmarks: [
        ...['Contract 1 → 0', 'Contract 2 → 1', 'Contract 3 → 2'],
        ...['Annex 1 → 3', 'Annex 2 → 4', 'Annex 3 → 5'],
      ],
      links: ['0 → 2', '0 → 1', '3 → 3', '3 → 4'],
      places: ['first', 'first_2', 'last', 'last_2'],
      fields: ['name = Kim on 0', 'name = Kim on 2', 'name_2 = Lee on 3', 'name_2 = Lee on 5'],
      attachments: ['prices (2).csv: of the annex', 'prices.csv: of the contract'],
      labels: ['i', 'ii', '1', '4', '5', '6'],
      layers: ['Contract draft: hidden', 'Annex draft: hidden'],
    })
    expect(renamed).toEqual([
      { input: 1, what: 'field', before: 'name', after: 'name_2' },
      { input: 1, what: 'destination', before: 'first', after: 'first_2' },
      { input: 1, what: 'destination', before: 'last', after: 'last_2' },
      { input: 1, what: 'attachment', before: 'prices.csv', after: 'prices (2).csv' },
    ])
    expect(lost).toEqual([])
  })

  test('can be mixed, and the bookmarks follow the pages', async () => {
    const picks = [...of(0, 0), ...ANNEX, ...of(0, 2, 1)]
    const { bookmarks, links, fields } = await partsOf(
      (await composePdf([contract, annex], picks)).bytes,
    )
    expect(bookmarks).toEqual([
      'Contract 1 → 0',
      ...['Annex 1 → 1', 'Annex 2 → 2', 'Annex 3 → 3'],
      ...['Contract 2 → 5', 'Contract 3 → 4'],
    ])
    expect(links).toEqual(['0 → 4', '0 → 5', '1 → 1', '1 → 2'])
    expect(fields).toEqual([
      ...['name = Kim on 0', 'name = Kim on 4'],
      ...['name_2 = Lee on 1', 'name_2 = Lee on 3'],
    ])
  })

  test('can be taken apart again', async () => {
    const { bytes } = await composePdf([contract, annex], [...CONTRACT, ...ANNEX])
    const [first, second] = await Promise.all(
      [of(0, 0, 1, 2), of(0, 3, 4, 5)].map(async (picks) => composePdf([bytes], picks)),
    )
    const { attachments, ...before } = await partsOf(contract)
    const again = await partsOf(first!.bytes)
    expect(again).toMatchObject(before)
    expect(again.attachments).toEqual(expect.arrayContaining(attachments))
    expect(await partsOf(second!.bytes)).toMatchObject({
      texts: ['Annex 1', 'Annex 2 | Annex draft', 'Annex 3'],
      bookmarks: ['Annex 1 → 0', 'Annex 2 → 1', 'Annex 3 → 2'],
      links: ['0 → 0', '0 → 1'],
      fields: ['name_2 = Lee on 0', 'name_2 = Lee on 2'],
      layers: ['Annex draft: hidden'],
    })
    expect(first!.lost.concat(second!.lost)).toEqual([])
  })

  test('keep the ways to their pages apart, in whichever bytes the names are written', async () => {
    const wide = (words: string) =>
      `<feff${Buffer.from(words, 'utf16le').swap16().toString('hex')}>`
    const withPlaces = (names: readonly string[], used: string) =>
      pdfOf(
        [{ entries: '/Annots [100 0 R]' }],
        [`<< /Type /Annot /Subtype /Link /Rect [20 20 90 40] /Dest ${used} >>`],
        `/Names << /Dests << /Names [${names.map((each) => `${each} [3 0 R /Fit]`).join(' ')}] >> >>`,
      )
    const plain = withPlaces(['(sec)', '(sec_2)', '(z)'], '(z)')
    const same = withPlaces(['(sec)'], '(sec)')
    const inWide = withPlaces([wide('sec'), wide('zz')], wide('sec'))
    for (const [files, taken, places] of [
      [[plain, same], 'sec_3', ['sec', 'sec_2', 'sec_3', 'z']],
      [[plain, inWide], 'sec_3', ['sec', 'sec_2', 'sec_3', 'z', 'zz']],
      [[inWide, same], 'sec_2', ['sec', 'sec_2', 'zz']],
    ] as const) {
      const { bytes, renamed } = await composePdf(files, [...of(0, 0), ...of(1, 0)])
      expect(renamed).toEqual([{ input: 1, what: 'destination', before: 'sec', after: taken }])
      expect(await partsOf(bytes)).toMatchObject({ links: ['0 → 0', '1 → 1'], places })
      expect(await writtenIn(bytes)).not.toContain(wide('sec').slice(0, 9).toUpperCase())
    }
  })

  test('keep their links when the names are in Korean and in Latin letters', async () => {
    const wide = (words: string) => PDFHexString.fromText(words).toString()
    const names = ['1_개요', 'intro', 'sum'].map((words) => `${wide(words)} [3 0 R /Fit]`)
    const file = pdfOf(
      [{ entries: `/Annots [<< /Subtype /Link /Rect [9 9 40 40] /Dest ${wide('1_개요')} >>]` }],
      [],
      `/Names << /Dests << /Names [${names.join(' ')}] >> >>`,
    )
    const { bytes } = await composePdf([file, contract], [...of(0, 0), ...of(1, 0)])
    const { catalog } = await PDFDocument.load(bytes)
    const written = catalog
      .lookup(PDFName.of('Names'), PDFDict)
      .lookup(PDFName.of('Dests'), PDFDict)
      .lookup(PDFName.of('Names'), PDFArray)
      .asArray()
      .filter((item) => item instanceof PDFHexString)
      .map((item) => item.decodeText())
    expect(written).toEqual([...written].sort())
    expect(written).toContain('1_개요')
  })

  test('list the layers of both when only one of them has an order for them', async () => {
    const layered = (layer: string, more: string) =>
      pdfOf(
        [{ drawing: '/OC /Own BDC EMC', resources: '/Properties << /Own 100 0 R >>' }],
        [`<< /Type /OCG /Name (${layer}) >>`],
        `/OCProperties << /OCGs [100 0 R] /D << ${more} >> >>`,
      )
    const [ordered, plain] = [layered('Ordered', '/Order [100 0 R]'), layered('Plain', '')]
    for (const files of [
      [ordered, plain],
      [plain, ordered],
    ]) {
      const { bytes } = await composePdf(files, [...of(0, 0), ...of(1, 0)])
      expect(await writtenIn(bytes)).toMatch(/\/Order \[ \d+ 0 R \d+ 0 R \]/)
    }
  })

  test('leave the tags of the second one behind, also when its bookmarks lead to them', async () => {
    const tagged = pdfOf(
      [{ entries: '/StructParents 0' }],
      [
        '<< /Type /Outlines /First 101 0 R /Last 101 0 R /Count 1 >>',
        '<< /Title (Chapter) /Parent 100 0 R /Dest [3 0 R /Fit] /SE 103 0 R >>',
        '<< /Type /StructTreeRoot /K [103 0 R] >>',
        '<< /Type /StructElem /S /H1 /P 102 0 R /Pg 3 0 R /K 0 >>',
      ],
      '/Outlines 100 0 R /MarkInfo << /Marked true >> /StructTreeRoot 102 0 R',
    )
    const { bytes, lost } = await composePdf([contract, tagged], [...CONTRACT, ...of(1, 0)])
    expect(await writtenIn(bytes)).not.toContain('StructElem')
    expect(lost).toEqual([{ input: 1, what: 'tags', places: [] }])
  })

  test('show and hide their layers as before', async () => {
    const shown = fileWithParts({
      ...{ title: 'Annex', value: 'Lee', attached: '', places: [0, 1], isLayerShown: true },
    })
    const layersOf = async (files: Uint8Array[]) =>
      (await partsOf((await composePdf(files, [...CONTRACT, ...ANNEX])).bytes)).layers
    const both = ['Annex draft: shown', 'Contract draft: hidden']
    expect((await layersOf([contract, shown])).sort()).toEqual(both)
    expect((await layersOf([shown, contract])).sort()).toEqual(both)
  })
})

describe('some pages of a file', () => {
  test('come with what is theirs, and the links to the others are named', async () => {
    const { bytes, lost } = await composePdf([contract], of(0, 1, 0))
    expect(await partsOf(bytes)).toEqual({
      texts: ['Contract 2 | Contract draft', 'Contract 1'],
      bookmarks: ['Contract 1 → 1', 'Contract 2 → 0'],
      links: ['1 → -1', '1 → 0'],
      places: ['first'],
      fields: ['name = Kim on 1'],
      attachments: ['prices.csv: of the contract'],
      labels: ['ii', 'i'],
      layers: ['Contract draft: hidden'],
    })
    expect(lost).toEqual([
      { input: 0, what: 'links', places: [{ page: 0, rect: [20, 50, 100, 62] }] },
    ])
  })

  test('come without anything of the others', async () => {
    const { bytes } = await composePdf([contract], of(0, 2))
    const written = await writtenIn(bytes)
    expect(written).toContain('Contract 3')
    expect(written).not.toMatch(/Contract [12]|draft/)
  })

  test('come with a bookmark to a web page, also when those under it go', async () => {
    const file = pdfOf(
      [{}, {}],
      [
        '<< /First 101 0 R /Last 101 0 R /Count 1 >>',
        '<< /Title (Website) /Parent 100 0 R /A << /S /URI /URI (https://example.com/) >> /First 102 0 R /Last 102 0 R /Count 1 >>',
        '<< /Title (Details) /Parent 101 0 R /Dest [5 0 R /Fit] >>',
      ],
      '/Outlines 100 0 R',
    )
    const { bookmarks } = await partsOf((await composePdf([file], of(0, 0))).bytes)
    expect(bookmarks).toHaveLength(1)
    expect(bookmarks[0]).toContain('Website')
  })

  test('come without a picture that is only listed with theirs', async () => {
    const picture = (words: string) =>
      stream(words, '/Type /XObject /Subtype /Form /BBox [0 0 9 9]')
    const resources = '/XObject 100 0 R'
    const file = pdfOf(
      [
        { drawing: '/One Do', resources },
        { drawing: '/Two Do', resources },
      ],
      ['<< /One 101 0 R /Two 102 0 R >>', picture('% the first'), picture('% the second')],
    )
    const written = await writtenIn((await composePdf([file], of(0, 0))).bytes)
    expect(written).toContain('% the first')
    expect(written).not.toContain('% the second')
  })

  test('come with their fills of a form without fields, and not with those of the others', async () => {
    const fillOf = (text: string, pageIndex: number) => ({
      ...{ id: text, kind: 'text' as const, pageIndex, rect: [20, 20, 90, 40], text },
    })
    const filled = (name: string) => {
      const fills = JSON.stringify([fillOf(`${name} 1`, 0), fillOf(`${name} 2`, 1)])
      const written = Buffer.from(fills).toString('hex')
      return pdfOf([{}, {}], [], `/GenOfficeStaticFormFills <${written}>`)
    }
    const picks = [...of(1, 1), ...of(0, 1)]
    const { bytes } = await composePdf([filled('Kim'), filled('Lee')], picks)
    expect(await readStaticFormFills(bytes)).toEqual([fillOf('Lee 2', 0), fillOf('Kim 2', 1)])
  })

  test('keep the fonts of comments, also when their looks do not say that they are drawings', async () => {
    const comment = (look: number) =>
      `<< /Type /Annot /Subtype /Stamp /Rect [20 20 90 40] /AP << /N ${look} 0 R >> >>`
    const looks = '/Type /XObject /BBox [0 0 70 20]'
    const file = pdfOf(
      [
        {
          entries: '/Annots [100 0 R 101 0 R]',
          fonts: `/OfPage ${fontNamed('OfPage')} /Unused ${fontNamed('Unused')}`,
        },
        {},
      ],
      [
        ...[comment(102), comment(103)],
        stream(
          'BT /Own 12 Tf (A) Tj ET',
          `${looks} /Resources << /Font << /Own ${fontNamed('OfLook')} >> >>`,
        ),
        stream('BT /OfPage 12 Tf (B) Tj ET', looks),
      ],
    )
    const written = await writtenIn((await composePdf([file], of(0, 0))).bytes)
    expect(written).toContain('/BaseFont /OfLook')
    expect(written).toContain('/BaseFont /OfPage')
    expect(written).not.toContain('/BaseFont /Unused')
  })

  test('come without a drawing or a tag that only the tags still name', async () => {
    const drawing = stream('% a drawing', '/Type /XObject /Subtype /Form /BBox [0 0 9 9]')
    const file = pdfOf(
      [
        { entries: '/StructParents 0' },
        { drawing: '/Two Do', resources: '/XObject << /Two 104 0 R >>' },
      ],
      [
        '<< /Type /StructTreeRoot /K [101 0 R 102 0 R 103 0 R 105 0 R] >>',
        '<< /Type /StructElem /S /P /P 100 0 R /Pg 3 0 R /K 0 >>',
        '<< /Type /StructElem /S /Figure /P 100 0 R /K << /Type /OBJR /Obj 104 0 R >> >>',
        '<< /Type /StructElem /S /P /P 100 0 R /K << /Type /MCR /Stm 104 0 R /MCID 0 >> >>',
        drawing,
        '<< /Type /StructElem /S /P /P 100 0 R /Pg 5 0 R /ID (a heading) >>',
      ],
      '/MarkInfo << /Marked true >> /StructTreeRoot 100 0 R',
    )
    const written = await writtenIn((await composePdf([file], of(0, 0))).bytes)
    expect(written.match(/StructElem/g)).toHaveLength(1)
    expect(written).not.toMatch(/a drawing|a heading/)
  })

  test('come without a copy of another page to which only a link leads', async () => {
    const link = '<< /Type /Annot /Subtype /Link /Rect [20 20 90 40] /Dest [101 0 R /Fit] >>'
    const page = '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 400 300] /Contents 102 0 R >>'
    const file = pdfOf(
      [{ drawing: text('Kept', 20, 200), entries: '/Annots [100 0 R]' }, {}],
      [link, page, stream(text('A copy', 20, 200))],
    )
    const { bytes, lost } = await composePdf([file], of(0, 0))
    expect(await writtenIn(bytes)).not.toContain('A copy')
    expect(lost).toEqual([])
  })

  test('are not where the file opens when that page is gone', async () => {
    const opensOn = async (picks: PagePick[]) =>
      (await writtenIn((await composePdf([file], picks)).bytes)).match(/OpenAction \[ (\S+)/)?.[1]
    const file = pdfOf([{}, {}], [], '/OpenAction [3 0 R /Fit]')
    expect(await opensOn(of(0, 0))).toMatch(/\d/)
    expect(await opensOn(of(0, 1))).toBeUndefined()
  })

  test('come without a look of tags that only theirs have', async () => {
    const tag = (page: number, look: string) =>
      `<< /Type /StructElem /S /P /P 100 0 R /Pg ${page} 0 R /C /${look} /K 0 >>`
    const file = pdfOf(
      [{ entries: '/StructParents 0' }, { entries: '/StructParents 1' }],
      [
        '<< /Type /StructTreeRoot /K [101 0 R 102 0 R] /ClassMap << /First << /O /Layout /Note (first look) >> /Second << /O /Layout /Note (second look) >> >> >>',
        tag(3, 'First'),
        tag(5, 'Second'),
      ],
      '/MarkInfo << /Marked true >> /StructTreeRoot 100 0 R',
    )
    const written = await writtenIn((await composePdf([file], of(0, 0))).bytes)
    expect(written).toContain('first look')
    expect(written).not.toContain('second look')
  })

  test('keep the tags of the file, which pages of another file lose', async () => {
    const tagged = withTags()
    const hasTags = async (files: Uint8Array[], picks: PagePick[]) => {
      const { bytes, lost } = await composePdf(files, picks)
      return [Buffer.from(bytes).includes('/StructTreeRoot'), lost.map(({ what }) => what)]
    }
    expect(await hasTags([tagged, contract], [...of(0, 0), ...ANNEX])).toEqual([true, []])
    expect(await hasTags([contract, tagged], [...CONTRACT, ...of(1, 0)])).toEqual([false, ['tags']])
  })

  test('keep the size that all pages of the file have together', async () => {
    const pages = '<< /Type /Pages /Count 1 /Kids [101 0 R] /MediaBox [0 0 123 45] /Rotate 90 >>'
    const page = '<< /Type /Page /Parent 100 0 R /Contents 4 0 R >>'
    const file = Buffer.from(pdfOf([{}], [pages, page]))
    const root = file.toString('latin1').replace('/Pages 2 0 R', '/Pages 100 0 R')
    const inherited = new Uint8Array(Buffer.from(root, 'latin1'))
    const { bytes } = await composePdf([contract, inherited], [...CONTRACT, ...of(1, 0)])
    const added = (await PDFDocument.load(bytes)).getPage(3)
    expect([added.getSize(), added.getRotation().angle]).toEqual([{ width: 123, height: 45 }, 90])
  })
})

const fontNamed = (font: string) =>
  `<< /Type /Font /Subtype /TrueType /BaseFont /${font} /FontDescriptor << /FontName /${font} >> >>`
/** As OpenOffice writes it: the page and the form have the same list of fonts. */
const formOfOpenOffice = (font: string, more = '') =>
  pdfOf(
    [
      {
        drawing: 'BT /Own 12 Tf 20 20 Td (Page) Tj ET',
        entries: '/Annots [102 0 R] /Resources << /Font 100 0 R >>',
      },
    ],
    [
      '<< /Own 101 0 R >>',
      fontNamed(font),
      `<< /Type /Annot /Subtype /Widget /FT /Tx /T (${font}) /V (Lee) /DA (/Own 11 Tf)
          /Rect [20 100 200 120] /P 3 0 R >>`,
    ],
    `/AcroForm << /Fields [102 0 R] /DR << /Font 100 0 R >> ${more} >>`,
  )

test('the fonts of two forms that are called the same are both found', async () => {
  const files = [formOfOpenOffice('First'), formOfOpenOffice('Second')]
  const { bytes } = await composePdf(files, [...of(0, 0), ...of(1, 0)])
  const document = await PDFDocument.load(bytes)
  const fontIn = (resources: PDFDict, key: string) =>
    [key, 'BaseFont'].reduce<unknown>(
      (found, each) => (found as PDFDict).lookup(PDFName.of(each)),
      resources.lookup(PDFName.of('Font')),
    )
  const loading = getDocument({ data: new Uint8Array(bytes), verbosity: 0 })
  const pdf = await loading.promise
  const form = document.getForm().acroForm.dict.lookup(PDFName.of('DR'), PDFDict)
  const fonts = await Promise.all(
    document.getPages().map(async ({ node }, index) => {
      const [field] = await (await pdf.getPage(index + 1)).getAnnotations()
      return [node.Resources()!, form].map((resources, place) =>
        String(fontIn(resources, place ? field.defaultAppearanceData.fontName : 'Own')),
      )
    }),
  )
  await loading.destroy()
  expect(fonts).toEqual([
    ['/First', '/First'],
    ['/Second', '/Second'],
  ])
})

test('a form that asks viewers to draw its fields asks for all of the new file', async () => {
  const asks = formOfOpenOffice('First', '/NeedAppearances true')
  const lostIn = async (...files: Uint8Array[]) => {
    const { bytes, lost } = await composePdf(files, [...of(0, 0), ...of(1, 0)])
    expect(await asksForAppearances(bytes)).toBe(true)
    return lost
  }
  const looks = { what: 'looksOfFields', places: [] }
  expect(await lostIn(asks, formOfOpenOffice('Second'))).toEqual([{ input: 1, ...looks }])
  expect(await lostIn(formOfOpenOffice('Second'), asks)).toEqual([{ input: 0, ...looks }])
  expect(await lostIn(asks, asks)).toEqual([])
  const noFields = pdfOf([{}], [], '/AcroForm << /Fields [] /NeedAppearances true >>')
  for (const files of [
    [noFields, formOfOpenOffice('Second')],
    [formOfOpenOffice('Second'), noFields],
  ]) {
    const { bytes } = await composePdf(files, [...of(0, 0), ...of(1, 0)])
    expect(await asksForAppearances(bytes)).toBe(false)
  }
  const { lost } = await composePdf(
    [pdfOf([{}]), formOfOpenOffice('Second'), asks],
    [0, 1, 2].flatMap((input) => of(input, 0)),
  )
  expect(lost).toEqual([{ input: 1, ...looks }])
})

test('a link goes on to the address that its file has in two parts', async () => {
  const link = `<< /Type /Annot /Subtype /Link /Rect [20 20 90 40]
    /A << /S /URI /URI (terms.html) >> >>`
  const site = pdfOf(
    [{ entries: '/Annots [100 0 R]' }],
    [link],
    '/URI << /Base (https://example.com/legal/) >>',
  )
  const { bytes } = await composePdf([contract, site], [...CONTRACT, ...of(1, 0)])
  expect(await writtenIn(bytes)).toContain(
    Buffer.from('https://example.com/legal/terms.html').toString('hex'),
  )
})

describe('the pages of a form', () => {
  const buttonsOn = async (options: readonly string[], chosen: string) => {
    const document = await PDFDocument.create()
    const group = document.getForm().createRadioGroup('plan')
    for (const option of options) group.addOptionToPage(option, document.addPage())
    group.select(chosen)
    return document.save()
  }
  const chosenIn = async (file: Uint8Array) => {
    const group = (await PDFDocument.load(file)).getForm().getRadioGroup('plan')
    return [group.getSelected(), group.getOptions()]
  }

  test('keep the chosen button of a group, and none when it was on another page', async () => {
    const file = await buttonsOn(['basic', 'gold', 'platinum'], 'gold')
    const { bytes } = await composePdf([file], of(0, 1, 2))
    expect(await chosenIn(bytes)).toEqual(['gold', ['gold', 'platinum']])
    const { bytes: others } = await composePdf([file], of(0, 0, 2))
    expect(await chosenIn(others)).toEqual([undefined, ['basic', 'platinum']])
  })

  test('keep the chosen button of a group that viewers draw themselves', async () => {
    const button = (page: number, look: string) =>
      `<< /Type /Annot /Subtype /Widget /Parent 100 0 R /AS /${look} /Rect [20 20 40 40] /P ${page} 0 R >>`
    const file = pdfOf(
      [{ entries: '/Annots [101 0 R]' }, { entries: '/Annots [102 0 R]' }],
      [
        '<< /FT /Btn /Ff 49152 /T (plan) /V /b /Kids [101 0 R 102 0 R] >>',
        ...[button(3, 'Off'), button(5, 'b')],
      ],
      '/AcroForm << /Fields [100 0 R] >>',
    )
    const written = await writtenIn((await composePdf([file], of(0, 1))).bytes)
    expect(written).toMatch(/\/V \/b\b/)
  })

  const field = (more: string) =>
    `<< /Type /Annot /Subtype /Widget /FT /Tx /Rect [20 100 200 120] ${more} >>`
  const formOf = (first: string, ...others: string[]) =>
    pdfOf(
      [{ drawing: text('A form', 20, 200), entries: '/Annots [100 0 R]' }],
      [first, ...others],
      `/AcroForm << /Fields [${others.length ? '101 0 R' : '100 0 R'}] >>`,
    )

  test('keep names apart, whichever way they are written', async () => {
    const inOne = formOf(field('/T (person.name) /V (Kim)'))
    const inTwo = formOf(
      field('/T (name) /V (Lee) /Parent 101 0 R'),
      '<< /T (person) /Kids [100 0 R] >>',
    )
    const orders = { inOne: [inOne, inTwo], inTwo: [inTwo, inOne] }
    for (const [first, files] of Object.entries(orders)) {
      const { bytes, renamed } = await composePdf(files, [...of(0, 0), ...of(1, 0)])
      const [own, added] = first === 'inOne' ? ['Kim', 'Lee'] : ['Lee', 'Kim']
      expect((await partsOf(bytes)).fields).toEqual([
        `person.name = ${own} on 0`,
        `person_2.name = ${added} on 1`,
      ])
      expect(renamed).toEqual([
        { input: 1, what: 'field', before: 'person.name', after: 'person_2.name' },
      ])
    }
  })

  test('keep names apart in groups that have no name', async () => {
    const [atTop, inside] = ['', '/T (form) '].map((title) =>
      formOf(
        field('/T (name) /V (Lee) /Parent 102 0 R'),
        `<< ${title}/Kids [102 0 R] >>`,
        '<< /Parent 101 0 R /Kids [100 0 R] >>',
      ),
    )
    const renamedIn = async (...files: Uint8Array[]) =>
      (await composePdf(files, [...of(0, 0), ...of(1, 0)])).renamed.map(
        ({ before, after }) => `${before} → ${after}`,
      )
    const flat = formOf(field('/T (name) /V (Kim)'))
    expect(await renamedIn(flat, atTop!)).toEqual(['name → name_2'])
    expect(await renamedIn(atTop!, flat)).toEqual(['name → name_2'])
    expect(await renamedIn(inside!, inside!)).toEqual(['form.name → form_2.name'])
  })

  test('come without what their field had on the others, whichever of its parts are listed', async () => {
    const button = (page: number, look: number) =>
      `<< /Type /Annot /Subtype /Widget /Parent 100 0 R /AS /${look} /Rect [20 20 40 40] /P ${page} 0 R /AP << /N << /${look} 103 0 R >> >> >>`
    const listed = (fields: string) =>
      pdfOf(
        [{ entries: '/Annots [101 0 R]' }, { entries: '/Annots [102 0 R]' }],
        [
          '<< /FT /Btn /Ff 49152 /T (plan) /V /0 /Opt [(Basic) (Pro)] /Kids [101 0 R 102 0 R] >>',
          ...[button(3, 0), button(5, 1)],
          stream('', '/Type /XObject /Subtype /Form /BBox [0 0 9 9]'),
        ],
        `/AcroForm << /Fields [${fields}] /CO [100 0 R] >>`,
      )
    for (const fields of ['101 0 R 102 0 R', '100 0 R 101 0 R']) {
      const written = await writtenIn((await composePdf([listed(fields)], of(0, 1))).bytes)
      expect(written).toMatch(/\/V \/Off/)
      expect(written).not.toMatch(/Basic|null/)
    }
    const none = await writtenIn((await composePdf([listed('101 0 R')], of(0, 1))).bytes)
    expect(none).toContain('Pro')
  })

  test('come without a field of another page that is written into the list itself', async () => {
    const own = (value: string, page: number) =>
      `<< /FT /Tx /T (${value}) /V (${value}) /Rect [20 100 200 120] /P ${page} 0 R >>`
    const file = pdfOf(
      [{}, {}],
      [`<< /T (group) /Kids [${own('Han', 3)} ${own('Choi', 5)}] >>`],
      `/AcroForm << /Fields [${own('Kim', 3)} ${own('Lee', 5)} 100 0 R] >>`,
    )
    const written = await writtenIn((await composePdf([file], of(0, 0))).bytes)
    expect(written).toMatch(/Kim.*Han|Han.*Kim/s)
    expect(written).not.toMatch(/Lee|Choi/)
  })

  test('come without the font of a field that is on another page', async () => {
    const asian = `<< /Type /Font /Subtype /Type0 /BaseFont /Asian /Encoding /UniKS-UTF16-H
      /DescendantFonts [${fontNamed('Asian')}] >>`
    const file = pdfOf(
      [{}, { entries: '/Annots [100 0 R]' }],
      [field('/T (name) /DA (/Asian 12 Tf) /P 5 0 R')],
      `/AcroForm << /Fields [100 0 R] /DA (/Other 12 Tf)
        /DR << /Font << /Asian ${asian} /Other ${fontNamed('Other')} >> >> >>`,
    )
    expect(await writtenIn((await composePdf([file], of(0, 0))).bytes)).not.toMatch(/Asian|Other/)
  })

  test('keep names apart when a place does not say of what field it is', async () => {
    const quartz = formOf(
      field('/T (name) /V (Kim)'),
      '<< /T (name) /FT /Tx /V (Kim) /Kids [100 0 R] >>',
    )
    const { bytes } = await composePdf([quartz, quartz], [...of(0, 0), ...of(1, 0)])
    const names = (await writtenIn(bytes)).match(/\/T .*/g)!
    expect(new Set(names).size).toBe(2)
    expect(names).toHaveLength(4)
  })

  test('keep the field of a page that says it is on another one', async () => {
    const file = pdfOf(
      [{ entries: '/Annots [100 0 R]' }, { entries: '/Annots [100 0 R]' }],
      [field('/T (name) /V (Kim) /P 3 0 R')],
      '/AcroForm << /Fields [100 0 R] >>',
    )
    const { bytes } = await composePdf([file], of(0, 1))
    expect(await writtenIn(bytes)).toContain('/V (Kim)')
    expect((await PDFDocument.load(bytes)).getForm().getFields()).toHaveLength(1)
  })

  test('keep a field that says it is on a page that goes, when it has a place on another', async () => {
    const file = pdfOf(
      [{ entries: '/Annots [101 0 R]' }, { entries: '/Annots [102 0 R]' }],
      [
        '<< /FT /Tx /T (name) /V (Kim) /P 3 0 R /Kids [101 0 R 102 0 R] >>',
        ...[3, 5].map(
          (page) => `<< /Subtype /Widget /Rect [9 9 90 30] /Parent 100 0 R /P ${page} 0 R >>`,
        ),
      ],
      '/AcroForm << /Fields [100 0 R] >>',
    )
    expect((await partsOf((await composePdf([file], of(0, 1))).bytes)).fields).toEqual([
      'name = Kim on 0',
    ])
  })

  test('do not ask viewers to draw fields that are not there any more', async () => {
    const asking = pdfOf(
      [{ entries: '/Annots [100 0 R]' }, {}],
      [field('/T (name) /P 3 0 R')],
      '/AcroForm << /Fields [100 0 R] /NeedAppearances true >>',
    )
    const { bytes } = await composePdf([asking, contract], [...of(0, 1), ...ANNEX])
    expect(await asksForAppearances(bytes)).toBe(false)
  })
})

test('the objects of a small file have low numbers', async () => {
  const file = pdfOf([{ drawing: text('Kept', 20, 200) }, {}], Array(5000).fill('null'))
  const { bytes } = await composePdf([file, contract], [...of(0, 0), ...of(1, 0)])
  const { context } = await PDFDocument.load(bytes)
  expect(context.largestObjectNumber).toBe(context.enumerateIndirectObjects().length)
  expect((await partsOf(bytes)).texts).toEqual(['Kept', 'Contract 1'])
})

const NUMBERS = [
  { numbers: 'kept', unused: [] },
  { numbers: 'new', unused: Array<string>(5000).fill('null') },
]

test.each(NUMBERS)(
  'what leads to nothing in a file does not lead to something in the new one, with $numbers numbers',
  async ({ unused }) => {
    const file = pdfOf(
      [{ entries: '/Thumb 5 0 R /Annots [100 0 R 6 0 R]' }],
      [
        '<< /Type /Annot /Subtype /Text /Rect [20 20 40 40] /Contents (Note) /Popup 7 0 R >>',
        ...unused,
      ],
    )
    const { bytes } = await composePdf([file, annex], [...of(0, 0), ...ANNEX])
    const page = (await PDFDocument.load(bytes)).getPage(0).node
    const annotations = page.lookup(PDFName.of('Annots'), PDFArray)
    expect(page.lookup(PDFName.of('Thumb'))).toBeUndefined()
    expect(annotations.lookup(0, PDFDict).lookup(PDFName.of('Popup'))).toBeUndefined()
    expect(annotations.lookup(1)).toBe(PDFNull)
  },
)

test('what leads to nothing in a file does not lead to what is written after it', async () => {
  const [largest] = (await PDFDocument.load(pdfOf([{}]))).context.enumerateIndirectObjects().at(-1)!
  const file = pdfOf([{ entries: `/Thumb ${largest.objectNumber + 1} 0 R` }])
  const { bytes } = await composePdf([file, annex], [...of(0, 0), ...ANNEX])
  const page = (await PDFDocument.load(bytes)).getPage(0).node
  expect(page.lookup(PDFName.of('Thumb'))).toBeUndefined()
})

test.each(NUMBERS)(
  'what only the end of a file or another reference leads to is still found, with $numbers numbers',
  async ({ unused }) => {
    const file = pdfOf(
      [{ entries: '/Annots 101 0 R' }, {}],
      [
        '(Annual report)',
        '102 0 R',
        '[103 0 R]',
        '<< /Type /Annot /Subtype /Text /Contents (Note) >>',
        ...unused,
      ],
    )
    const withInfo = Buffer.from(
      Buffer.from(file)
        .toString('latin1')
        .replace('/Root 1 0 R', '/Root 1 0 R /Info << /Title 100 0 R >>'),
      'latin1',
    )
    const { bytes } = await composePdf([withInfo], of(0, 0))
    const document = await PDFDocument.load(bytes, { updateMetadata: false })
    expect(document.getTitle()).toBe('Annual report')
    const { context } = document
    let annotations = document.getPage(0).node.get(PDFName.of('Annots'))
    while (annotations instanceof PDFRef) annotations = context.lookup(annotations)
    expect((annotations as PDFArray).lookup(0, PDFDict).toString()).toContain('(Note)')
  },
)

test.each(NUMBERS)(
  'a color profile that pages share is found by each of them, with $numbers numbers',
  async ({ unused }) => {
    const page = { drawing: '/Own cs 0 0 1 sc 20 20 50 50 re f', resources: '/ColorSpace 100 0 R' }
    const file = pdfOf(
      [page, page, {}],
      ['<< /Own [/ICCBased 101 0 R] >>', stream('', '/N 3'), ...unused],
    )
    const { bytes } = await composePdf([file], of(0, 0, 1))
    const pages = (await PDFDocument.load(bytes)).getPages()
    for (const { node } of pages) {
      const color = node
        .Resources()!
        .lookup(PDFName.of('ColorSpace'), PDFDict)
        .lookup(PDFName.of('Own'), PDFArray)
      expect(String(color.lookup(1, PDFRawStream).dict)).toContain('/N 3')
    }
  },
)

test('a packed file does not grow when it is added to one that is not', async () => {
  const document = await PDFDocument.create()
  document.addPage()
  for (let index = 0; index < 2000; index++)
    document.addPage().node.set(PDFName.of('Own'), PDFName.of('Entry'))
  const packed = await document.save()
  const { bytes } = await composePdf(
    [contract, packed],
    [...CONTRACT, ...of(1, ...document.getPageIndices())],
  )
  expect(bytes.length).toBeLessThan(2 * (contract.length + packed.length))
})

test('what all pages take from above is written once', async () => {
  const names = Array.from({ length: 50 }, (_, index) => `/Listed${index} 4 0 R`).join(' ')
  const file = Buffer.from(
    pdfOf(
      Array.from({ length: 20 }, () => ({})),
      [
        `<< /Type /Pages /Count 20 /Resources << /XObject << ${names} >> >>
        /Kids [${Array.from({ length: 20 }, (_, page) => `${101 + page} 0 R`).join(' ')}] >>`,
        ...Array.from(
          { length: 20 },
          () => '<< /Type /Page /Parent 100 0 R /MediaBox [0 0 9 9] >>',
        ),
      ],
    ),
  )
  const inherited = new Uint8Array(
    Buffer.from(file.toString('latin1').replace('/Pages 2 0 R', '/Pages 100 0 R'), 'latin1'),
  )
  const everyPage = of(0, ...Array.from({ length: 20 }, (_, page) => page))
  const { bytes } = await composePdf([inherited, contract], [...everyPage, ...of(1, 0)])
  expect((await writtenIn(bytes)).match(/Listed0 /g)).toHaveLength(1)
})

test('a page that a file has in two places is two pages', async () => {
  const twice = Buffer.from(
    Buffer.from(pdfOf([{ drawing: text('Same', 20, 200) }, { drawing: text('Other', 20, 200) }]))
      .toString('latin1')
      .replace('/Kids [3 0 R 5 0 R]', '/Kids [3 0 R 3 0 R]'),
    'latin1',
  )
  const textsOf = async (files: Uint8Array[], picks: PagePick[]) =>
    (await partsOf((await composePdf(files, picks)).bytes)).texts
  expect(await textsOf([twice], of(0, 1))).toEqual(['Same'])
  expect(await textsOf([contract, twice], [...of(0, 0), ...of(1, 0, 1)])).toEqual([
    ...['Contract 1', 'Same', 'Same'],
  ])
})

test('an empty page can have content without a byte', async () => {
  const empty = '<< /Length 0 /Filter /FlateDecode >>\nstream\n\nendstream'
  const file = pdfOf([{ entries: '/Contents 100 0 R' }, {}], [empty])
  expect((await partsOf((await composePdf([file], of(0, 0))).bytes)).texts).toEqual([''])
})

test('what programs keep of pages for themselves does not stay, and is named', async () => {
  const kept = (words: string) => stream(words, '/Type /XObject /Subtype /Form /BBox [0 0 9 9]')
  const file = pdfOf(
    [{ entries: '/DPart 102 0 R' }, { entries: '/DPart 103 0 R' }],
    [
      kept('% a stamp'),
      '<< /Type /DPartRoot /DPartRootNode 104 0 R >>',
      '<< /Type /DPart /Parent 104 0 R /DPM << /Customer (first one) >> >>',
      '<< /Type /DPart /Parent 104 0 R /DPM << /Customer (second one) >> >>',
      '<< /Type /DPart /Parent 101 0 R /DParts [[102 0 R 103 0 R]] >>',
    ],
    '/Names << /AP << /Names [(Stamp) 100 0 R] >> >> /DPartRoot 101 0 R',
  )
  const { bytes, lost } = await composePdf([file], of(0, 0))
  expect(await writtenIn(bytes)).not.toMatch(/a stamp|second one/)
  expect(lost).toEqual([{ input: 0, what: 'applicationData', places: [] }])
})

test('words that a screen reader says for several pages are named when they go', async () => {
  const file = pdfOf(
    [{ entries: '/StructParents 0' }, { entries: '/StructParents 1' }],
    [
      '<< /Type /StructTreeRoot /K [101 0 R] >>',
      `<< /Type /StructElem /S /Figure /P 100 0 R /Alt (A chart of two pages)
        /K [<< /Type /MCR /Pg 3 0 R /MCID 0 >> << /Type /MCR /Pg 5 0 R /MCID 0 >>] >>`,
    ],
    '/MarkInfo << /Marked true >> /StructTreeRoot 100 0 R',
  )
  const { bytes, lost } = await composePdf([file], of(0, 0))
  expect(await writtenIn(bytes)).not.toContain('A chart')
  expect(lost).toEqual([{ input: 0, what: 'tags', places: [] }])
})

test('what the new file can not have is named', async () => {
  const script = '<< /S /JavaScript /JS (this.getField\\("name"\\).value = 1) >>'
  const file = pdfOf(
    [{ drawing: text('A page', 20, 200) }, {}],
    [],
    `/Names << /JavaScript << /Names [(start) ${script}] >> /Templates << /Names [(more) 5 0 R] >> >>
     /Threads [<< /Type /Thread >>] /PieceInfo << >> /OutputIntents [<< /S /GTS_PDFX >>]`,
  )
  const { lost } = await composePdf([contract, file], [...CONTRACT, ...of(1, 0, 1)])
  expect(lost.map(({ what }) => what).sort()).toEqual([
    ...['applicationData', 'articles', 'colorProfile', 'scripts', 'templates'],
  ])
  const { bytes, lost: ofForm } = await composePdf(
    [withXfa(), contract],
    [...of(0, 0), ...of(1, 0)],
  )
  expect(ofForm).toContainEqual({ input: 0, what: 'xfa', places: [] })
  expect((await partsOf(bytes)).fields).toEqual(['name = Kim on 0', 'name_2 = Kim on 1'])
})

describe('a signature', () => {
  const DOT = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
    'base64',
  )
  const RIGHTS = '/Perms << /UR3 << /Type /Sig /ByteRange [0 1 2 3] /Contents <00> >> >>'

  test('does not stay on pages that it does not hold for any more, and is named', async () => {
    const signer = issue('Alice', issue('Root', null, AUTHORITY), PERSON)
    const signed = await signedBy(signer, unsigned(), {
      visible: { pageIndex: 0, position: 'bottom-right', width: 80, height: 30, png: DOT },
    })
    expect(await readPdfSignatures(signed)).toHaveLength(1)
    const { bytes, lost } = await composePdf(
      [signed, contract],
      [...of(0, 0), ...CONTRACT.map(({ page }) => ({ input: 1, page }))],
    )
    expect(lost).toEqual([{ input: 0, what: 'signatures', places: [] }])
    expect(await readPdfSignatures(bytes)).toEqual([])
    const written = await writtenIn(bytes)
    expect(written).not.toMatch(/ByteRange|SigFlags/)
    expect(written).toContain('/FT /Sig')
    const [page] = (await PDFDocument.load(bytes)).getPages()
    const [widget] = page!.node.Annots()!.asArray()
    expect(String(page!.doc.context.lookup(widget!, PDFDict))).toContain('/AP')
  })

  test('for the rights of readers is no signature of the document', async () => {
    const file = pdfOf([{}], [], RIGHTS)
    const { bytes, lost } = await composePdf([file], of(0, 0))
    expect(lost).toEqual([])
    expect(await writtenIn(bytes)).not.toContain('UR3')
  })
})

test('a file whose pages are made by an XFA form is refused, wherever it is', async () => {
  const made = withXfa({ makesPages: true })
  await expect(composePdf([made], of(0, 0))).rejects.toThrow(PagesMadeByXfa)
  await expect(composePdf([contract, made], CONTRACT)).rejects.toThrow(PagesMadeByXfa)
})

test('pages can be chosen by how many there are', async () => {
  const { bytes } = await composePdf([contract, annex], ([first, second]) => [
    ...of(0, first! - 1),
    ...of(1, second! - 1),
  ])
  expect((await partsOf(bytes)).texts).toEqual(['Contract 3', 'Annex 3'])
})

test('a file has at least one page, and each page once', async () => {
  await expect(composePdf([contract], [])).rejects.toThrow('at least one page')
  await expect(composePdf([contract], of(0, 1, 1))).rejects.toThrow('once')
  await expect(composePdf([contract], of(0, 3))).rejects.toThrow('no page 3')
})
