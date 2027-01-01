import { PDFDocument } from 'pdf-lib'
import { describe, expect, test } from 'vitest'
import { pdfOf, stream, text } from '../library/files/tests/pdfs'
import { redactForGood } from '../pdf/redact'
import { checkFinished } from '../pdf/redact/check'
import { wordsShownIn } from '../pdf/redact/shown-words'
import { wordsToFind } from '../pdf/redact/words'
import { dropWhatNothingRefersTo } from '../pdf/unreferenced'
import { partsOf } from './pdf-parts'
import {
  changedWith,
  everythingIn,
  glyphFont,
  GLYPHS_OF_NAME,
  inGlyphs,
  NAME,
  ON_FIRST_PAGE,
  REFUSE,
  refusalOf,
} from './redacted-pdfs'

const HELVETICA = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'
const FONTS = '/Resources << /Font << /G 110 0 R >> >>'
const FORM = '/Type /XObject /Subtype /Form /BBox [0 0 160 20]'

type Given = { more: (string | Buffer)[]; page?: string; catalog?: string; hasName?: boolean }
const withParts = ({ more, page = '', catalog = '', hasName = true }: Given) =>
  pdfOf(
    [
      {
        drawing: `${text('Paid to', 20, 200)}${hasName ? inGlyphs(NAME, 100, 200) : ''}`,
        fonts: '/G 110 0 R',
        entries: page,
      },
    ],
    [...more, ...Array<string>(10 - more.length).fill('null'), ...glyphFont(110)],
    catalog,
  )

async function refusalOfFinished(file: Uint8Array): Promise<string> {
  const words = wordsToFind(
    [
      {
        text: NAME,
        runs: [{ start: 0, end: NAME.length }],
        parts: [{ start: 0, end: NAME.length }],
      },
    ],
    [],
  )
  const checked = await checkFinished(await changedWith(file, dropWhatNothingRefersTo), {
    areas: [],
    words,
    shown: wordsShownIn([], words.shown),
    unread: [],
    pictures: [],
    mayHaveUnreadableFiles: false,
  }).then(
    () => 'nothing',
    (error: Error) => error.message,
  )
  return checked
}

describe('a page that is not in the list of pages', () => {
  const copied = (hasName = true) =>
    withParts({
      hasName,
      page: '/Annots [101 0 R 102 0 R] /StructParents 0',
      catalog:
        '/Outlines 103 0 R /Dests << /There [100 0 R /Fit] >> /StructTreeRoot 105 0 R /OpenAction [100 0 R /Fit]',
      more: [
        `<< /Type /Page /MediaBox [0 0 400 300] /Contents 107 0 R ${FONTS} /Annots [108 0 R] >>`,
        '<< /Type /Annot /Subtype /Link /Rect [20 20 60 32] /Dest [100 0 R /Fit] >>',
        '<< /Type /Annot /Subtype /Link /Rect [80 20 120 32] /Dest /There >>',
        '<< /Type /Outlines /First 104 0 R /Last 104 0 R /Count 1 >>',
        '<< /Title (The copy) /Parent 103 0 R /Dest [100 0 R /Fit] >>',
        '<< /Type /StructTreeRoot /K [106 0 R] >>',
        '<< /Type /StructElem /S /P /P 105 0 R /Pg 100 0 R /K 0 >>',
        stream(inGlyphs(NAME, 100, 200)),
        '<< /Type /Annot /Subtype /Text /Rect [0 0 9 9] /P 100 0 R /Contents (On the copy) >>',
      ],
    })

  test('goes with all that leads to it', async () => {
    const { bytes, changed } = await redactForGood(copied(), [ON_FIRST_PAGE], REFUSE)
    const said = await everythingIn(bytes)
    expect(said).not.toMatch(GLYPHS_OF_NAME)
    expect(said).not.toContain('On the copy')
    const { context } = await PDFDocument.load(bytes)
    const pages = context
      .enumerateIndirectObjects()
      .filter(([, part]) => /\/Type \/Page\b/.test(String(part)))
    expect(pages).toHaveLength(1)
    expect((await partsOf(bytes)).links).toEqual([])
    expect(changed).toEqual(
      expect.arrayContaining([
        { before: { page: 0, rect: [20, 20, 60, 32] }, after: null },
        { before: { page: 0, rect: [80, 20, 120, 32] }, after: null },
        { before: { bookmark: [0] }, after: { bookmark: [0] } },
      ]),
    )
  })

  test('is not in a finished file', async () => {
    expect(await refusalOfFinished(copied(false))).toContain('not in the list of its pages')
  })
})

describe('content at a place that nobody knows', () => {
  const heldBy = (entries: string, hasName = true) =>
    withParts({
      hasName,
      page: '/Tool 100 0 R',
      more: [`<< /Kept [101 0 R] ${entries} >>`, stream(inGlyphs(NAME, 100, 200))],
    })

  test('is read with the fonts beside it', async () => {
    await refusalOf(heldBy(FONTS), [ON_FIRST_PAGE])
    expect(await refusalOfFinished(heldBy(FONTS, false))).toContain(
      'still in a drawing that no page shows (Kept)',
    )
  })

  test('is refused when nobody can tell its letters', async () => {
    const { message } = await refusalOf(heldBy(''), [ON_FIRST_PAGE])
    expect(message).toContain('nobody can tell what a part of it says that no page shows (Kept)')
    expect(await refusalOfFinished(heldBy('', false))).toContain('nobody can tell')
  })

  test('is no reason to refuse when it draws no text', async () => {
    const file = withParts({
      page: '/Tool 100 0 R',
      more: ['<< /Kept 101 0 R >>', stream('0 0 m 9 9 l S')],
    })
    const { changed } = await redactForGood(file, [ON_FIRST_PAGE], REFUSE)
    expect(changed).toEqual([])
  })

  test('goes when a program keeps it for itself', async () => {
    const file = withParts({
      page: '/PieceInfo << /Tool << /Private 100 0 R >> >>',
      more: [stream(inGlyphs(NAME, 100, 200))],
    })
    const { bytes } = await redactForGood(file, [ON_FIRST_PAGE], REFUSE)
    expect(await everythingIn(bytes)).not.toMatch(GLYPHS_OF_NAME)
  })
})

describe('a drawing that no page shows any more', () => {
  test('goes when only a tag names it', async () => {
    const file = pdfOf(
      [
        {
          drawing: 'q 1 0 0 1 100 200 cm /Fm Do Q',
          resources: '/XObject << /Fm 100 0 R >>',
          entries: '/StructParents 0',
        },
      ],
      [
        stream(
          `/P << /MCID 0 >> BDC ${text(NAME, 0, 0)} EMC`,
          `${FORM} /Resources << /Font << /F 103 0 R >> >>`,
        ),
        '<< /Type /StructTreeRoot /K [102 0 R] >>',
        '<< /Type /StructElem /S /P /P 101 0 R /Pg 3 0 R /K [<< /Type /MCR /Pg 3 0 R /Stm 100 0 R /MCID 0 >>] >>',
        HELVETICA,
      ],
      '/StructTreeRoot 101 0 R',
    )
    const { bytes } = await redactForGood(file, [ON_FIRST_PAGE], REFUSE)
    expect(await everythingIn(bytes)).not.toContain(NAME)
  })

  test.each([
    ['with the name', `${FORM} ${FONTS}`],
    ['with letters that nobody can tell', FORM],
  ])('goes when only a form offers it, %s', async (_, entries) => {
    const file = withParts({
      catalog: '/AcroForm << /Fields [] /DR << /XObject << /Old 100 0 R >> >> >>',
      more: [stream(inGlyphs(NAME, 0, 0), entries)],
    })
    const { bytes } = await redactForGood(file, [ON_FIRST_PAGE], REFUSE)
    expect(await everythingIn(bytes)).not.toMatch(GLYPHS_OF_NAME)
  })
})

test('an attached PDF is read with the pages that are not in its list', async () => {
  const inner = withParts({
    hasName: false,
    page: '/Annots [101 0 R]',
    more: [
      `<< /Type /Page /MediaBox [0 0 400 300] /Contents 102 0 R ${FONTS} >>`,
      '<< /Type /Annot /Subtype /Link /Rect [20 20 60 32] /Dest [100 0 R /Fit] >>',
      stream(inGlyphs(NAME, 100, 200)),
    ],
  })
  const file = pdfOf(
    [{ drawing: text(NAME, 100, 200) }],
    [
      '<< /Type /Filespec /F (inner.pdf) /UF (inner.pdf) /EF << /F 101 0 R >> >>',
      stream(Buffer.from(inner), '/Type /EmbeddedFile'),
    ],
    '/Names << /EmbeddedFiles << /Names [(inner.pdf) 100 0 R] >> >>',
  )
  const { changed } = await redactForGood(file, [ON_FIRST_PAGE], REFUSE)
  expect(changed).toEqual([{ before: { attachment: 'inner.pdf' }, after: null }])
})
