import { decodePDFRawStream, PDFDict, PDFDocument, PDFName, PDFRawStream } from 'pdf-lib'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { describe, expect, test } from 'vitest'
import { readStaticFormFills } from '../../apps/pdf/src/main/save-pdf'
import { pdfOf, stream, text, withTags, withXfa } from '../library/files/tests/pdfs'
import { composePdf, type PagePick } from '../pdf/compose'
import { asksForAppearances } from './pdf-fields'
import { fileWithParts, partsOf } from './pdf-parts'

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
      attachments: ['prices.csv: of the contract', 'prices (2).csv: of the annex'],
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

test('a file has at least one page, and each page once', async () => {
  await expect(composePdf([contract], [])).rejects.toThrow('at least one page')
  await expect(composePdf([contract], of(0, 1, 1))).rejects.toThrow('once')
  await expect(composePdf([contract], of(0, 3))).rejects.toThrow('no page 3')
})
