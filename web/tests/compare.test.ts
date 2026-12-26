import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { strToU8, unzipSync, zipSync } from 'fflate'
import { PNG } from 'pngjs'
import { describe, expect, it } from 'vitest'
import { sample } from './browser/editor'
import {
  deckDifferences,
  differentParts,
  layoutDifferences,
  workbookDifferences,
  type DeckSnapshot,
  type WorkbookSnapshot,
} from './compare/differences'
import { LARGE_DOCUMENT_BYTES, uncompressedBytes } from './compare/document'
import { judge, known } from './compare/known'
import type { Layout, Line } from './compare/layout'
import { comparePictures, pictureDifference } from './compare/pictures'
import { problemsAddedBySaving } from './compare/schema'
import { table, verdict } from './compare/table'

const line = (text: string, changes: Partial<Line> = {}): Line => ({
  text,
  page: 0,
  paragraph: 0,
  part: 'body',
  left: 96,
  top: 96,
  right: 300,
  bottom: 116,
  ...changes,
})
const layout = (lines: Line[], pages = [{ start: 0, end: 900 }]): Layout => ({
  pages,
  sheets: pages.map((_, index) => ({ left: 0, top: index * 1200, width: 794, height: 1123 })),
  lines,
})
const kinds = (desktop: Layout, browser: Layout) =>
  layoutDifferences(desktop, browser).map(({ kind }) => kind)

describe('the layouts of the two sides', () => {
  const text = [line('one two'), line('three', { top: 120, bottom: 140 })]

  it('are the same when nothing moved by more than half a pixel', () => {
    const nudged = text.map((each) => ({ ...each, top: each.top + 0.4 }))
    expect(layoutDifferences(layout(text), layout(nudged))).toEqual([])
  })

  it('differ when a line moved', () => {
    const moved = [text[0]!, { ...text[1]!, top: 121, bottom: 141 }]
    expect(layoutDifferences(layout(text), layout(moved))).toMatchObject([
      { kind: 'line positions', what: '1 of 2 lines, up to 1.00 px: page 1 "three" top +1.00 px' },
    ])
  })

  it('differ when a word went to the next line', () => {
    const wrapped = [line('one'), line('two three', { top: 120, bottom: 140 })]
    expect(kinds(layout(text), layout(wrapped))).toEqual(['line breaks'])
  })

  it('differ when one side has a line more', () => {
    const longer = [...text, line('four', { paragraph: 1, top: 150, bottom: 170 })]
    expect(kinds(layout(text), layout(longer))).toEqual(['line breaks'])
    expect(kinds(layout(longer), layout(text))).toEqual(['line breaks'])
  })

  it('differ when a page starts with another line', () => {
    const pages = [
      { start: 0, end: 900 },
      { start: 900, end: 1800 },
    ]
    const later = [line('one', { page: 0 }), line('two', { paragraph: 1, page: 1 })]
    const sooner = [line('one', { page: 1 }), line('two', { paragraph: 1, page: 1 })]
    expect(kinds(layout(later, pages), layout(sooner, pages))).toEqual([
      'page breaks',
      'line positions',
    ])
  })

  it('differ when the number of pages differs', () => {
    const two = layout(text, [
      { start: 0, end: 900 },
      { start: 900, end: 950 },
    ])
    expect(kinds(layout(text), two)).toContain('page count')
  })
})

describe('the workbooks of the two sides', () => {
  const base: WorkbookSnapshot = {
    sheets: [
      {
        name: 'Data',
        cells: {
          A1: { value: 'Sales', type: 1, formula: null, sharedId: null },
          B1: { value: 120.5, type: 2, formula: '=SUM(C1:D1)', sharedId: null },
        },
      },
    ],
  }

  it('are the same within floating-point rounding', () => {
    const close: WorkbookSnapshot = {
      sheets: [
        {
          name: 'Data',
          cells: {
            ...base.sheets[0]!.cells,
            B1: { ...base.sheets[0]!.cells.B1!, value: 120.5 + 1e-13 },
          },
        },
      ],
    }
    expect(workbookDifferences(base, close)).toEqual([])
  })

  it('differ when a calculated value or sheet list changes', () => {
    const wrongValue: WorkbookSnapshot = {
      sheets: [
        {
          name: 'Data',
          cells: {
            ...base.sheets[0]!.cells,
            B1: { ...base.sheets[0]!.cells.B1!, value: 121.5 },
          },
        },
      ],
    }
    expect(workbookDifferences(base, wrongValue)).toMatchObject([
      { kind: 'calculated values', what: expect.stringContaining('Data!B1') },
    ])
    expect(
      workbookDifferences(base, { sheets: [...base.sheets, { name: 'Extra', cells: {} }] }).map(
        ({ kind }) => kind,
      ),
    ).toEqual(['sheets'])
  })
})

describe('the decks of the two sides', () => {
  const base: DeckSnapshot = {
    slides: [
      {
        width: 960,
        height: 540,
        nodes: [
          {
            id: 'sp-1',
            type: 'text',
            left: 50,
            top: 40,
            width: 400,
            height: 80,
            lines: [['Quarterly Plan']],
          },
        ],
      },
    ],
  }

  it('are the same within half a pixel', () => {
    const nudged: DeckSnapshot = {
      slides: [
        {
          ...base.slides[0]!,
          nodes: [{ ...base.slides[0]!.nodes[0]!, left: 50.4 }],
        },
      ],
    }
    expect(deckDifferences(base, nudged)).toEqual([])
  })

  it('differ when an element moves or wraps differently', () => {
    const shifted: DeckSnapshot = {
      slides: [
        {
          ...base.slides[0]!,
          nodes: [{ ...base.slides[0]!.nodes[0]!, left: 52, lines: [['Quarterly', 'Plan']] }],
        },
      ],
    }
    expect(deckDifferences(base, shifted).map(({ kind }) => kind)).toEqual([
      'line breaks',
      'element positions',
    ])
  })

  it('differ when slide count or slide size differs', () => {
    const resized: DeckSnapshot = {
      slides: [{ ...base.slides[0]!, width: 1000 }, base.slides[0]!],
    }
    expect(deckDifferences(base, resized).map(({ kind }) => kind)).toEqual([
      'slide count',
      'slide size',
    ])
  })
})

describe('two pictures of a page', () => {
  const page = (paint: { width: number; height: number; gray: number }[]) => {
    const picture = new PNG({ width: 1586, height: 2244 })
    picture.data.fill(255)
    for (const { width, height, gray } of paint)
      for (let y = 300; y < 300 + height; y++)
        for (let x = 300; x < 300 + width; x++)
          picture.data.fill(gray, (y * picture.width + x) * 4, (y * picture.width + x) * 4 + 3)
    return picture
  }
  const differs = (...paint: Parameters<typeof page>[0]) =>
    pictureDifference(page([]), page(paint)).isReal

  it('are the same when a letter is drawn a quarter of a pixel further', () => {
    expect(differs({ width: 14, height: 16, gray: 191 })).toBe(false)
  })
  it('differ by a thin gray line', () => {
    expect(differs({ width: 515, height: 1, gray: 191 })).toBe(true)
  })
  it('differ by a full stop', () => {
    expect(differs({ width: 4, height: 4, gray: 0 })).toBe(true)
  })
  it('differ by a light shade behind one word', () => {
    expect(differs({ width: 80, height: 30, gray: 245 })).toBe(true)
  })
  it('differ when the paper has another size', () => {
    expect(pictureDifference(page([]), new PNG({ width: 1586, height: 2112 })).isReal).toBe(true)
  })
  it('writes the difference image and drops the raw PNG buffer from its result', () => {
    const folder = mkdtempSync(join(tmpdir(), 'compare-pictures-test-'))
    try {
      const a = PNG.sync.write(page([]))
      const b = PNG.sync.write(page([{ width: 4, height: 4, gray: 0 }]))
      const result = comparePictures(a, b, folder, 1)
      expect(result.isReal).toBe(true)
      expect('picture' in result).toBe(false)
      expect(existsSync(join(folder, 'page-001-desktop.png'))).toBe(true)
      expect(existsSync(join(folder, 'page-001-browser.png'))).toBe(true)
      expect(existsSync(join(folder, 'page-001-difference.png'))).toBe(true)
    } finally {
      rmSync(folder, { recursive: true, force: true })
    }
  })
})

describe('large document detection', () => {
  it('measures uncompressed ZIP entries even when highly compressible', () => {
    const compressible = zipSync({ 'word/document.xml': strToU8('a'.repeat(LARGE_DOCUMENT_BYTES)) })
    expect(compressible.byteLength).toBeLessThan(10_000)
    expect(uncompressedBytes(compressible)).toBe(LARGE_DOCUMENT_BYTES)
  })

  it('falls back to raw byte length for non-ZIP files', () => {
    const encrypted = new Uint8Array(18_432)
    expect(uncompressedBytes(encrypted)).toBe(18_432)
  })
})

describe('password-protected fixtures', () => {
  it('explains the expected password-refusal dialog and flags unexpected outcomes', () => {
    for (const file of ['office-agile-password.docx', 'office-standard-password.docx']) {
      const doc = `apps/docs/tests/encrypted-fixtures/${file}`
      const expected = {
        kind: 'opening' as const,
        what:
          `암호로 보호됨 "${file}"은(는) 암호로 보호되어 있습니다. 열려면 암호를 입력하세요. 암호 취소 확인, ` +
          `here 파일을 열 수 없습니다 ${file}: 암호로 보호된 문서입니다. 먼저 Word에서 암호를 해제해 주세요. OK`,
      }
      expect(judge(doc, [expected], known).problems).toEqual([])
      expect(judge(doc, [expected], known).explained).toHaveLength(1)
      expect(
        judge(doc, [{ kind: 'opening', what: 'the document, here something else' }], known)
          .problems,
      ).toHaveLength(2)
    }
  })
})

describe('two saved files', () => {
  const withPart = (file: Buffer, name: string, change: (xml: string) => string) => {
    const parts = unzipSync(file)
    parts[name] = strToU8(change(new TextDecoder().decode(parts[name])))
    return Buffer.from(zipSync(parts))
  }

  const original = sample('report.docx')

  it('are compared part by part', () => {
    expect(differentParts(original, original)).toEqual([])
    const changed = differentParts(
      original,
      withPart(original, 'word/styles.xml', (xml) => xml.replace('heading 1', 'heading 9')),
    )
    expect(changed.map(({ part }) => part)).toEqual(['word/styles.xml'])
    expect(changed[0]!.at).toContain('heading 9')
  })

  it('name a part that only one of them has', () => {
    const parts = unzipSync(original)
    delete parts['word/footnotes.xml']
    expect(differentParts(original, zipSync(parts))).toEqual([
      { part: 'word/footnotes.xml', at: 'only in the first' },
    ])
  })

  it('show the schema problems that saving added and no others for Word', () => {
    const wrong = (xml: string) => xml.replace('<w:jc w:val="center"/>', '<w:jc w:val="nowhere"/>')
    const damaged = withPart(original, 'word/document.xml', wrong)
    expect(problemsAddedBySaving(original, original)).toEqual([])
    expect(problemsAddedBySaving(damaged, damaged)).toEqual([])
    const added = problemsAddedBySaving(original, damaged)
    expect(added.map(({ part }) => part)).toContain('word/document.xml')
    expect(added[0]!.message).toContain('nowhere')
  })

  it('show the schema problems that saving added for Excel and PowerPoint', () => {
    const book = sample('sales.xlsx')
    expect(problemsAddedBySaving(book, book, 'sheets')).toEqual([])
    const brokenBook = withPart(book, 'xl/worksheets/sheet1.xml', (xml) =>
      xml.replace('<c r="A1"', '<c r="A1" t="bogus"'),
    )
    expect(problemsAddedBySaving(book, brokenBook, 'sheets').map(({ part }) => part)).toContain(
      'xl/worksheets/sheet1.xml',
    )

    const deck = sample('plan.pptx')
    expect(problemsAddedBySaving(deck, deck, 'slides')).toEqual([])
    const brokenDeck = withPart(deck, 'ppt/slides/slide1.xml', (xml) =>
      xml.replace('<a:t>', '<a:rPr sz="50"/><a:t>'),
    )
    expect(problemsAddedBySaving(deck, brokenDeck, 'slides').map(({ part }) => part)).toContain(
      'ppt/slides/slide1.xml',
    )
  })

  it('ignores random a16:creationId UUIDs in PowerPoint XML while catching any other byte change', () => {
    const deck = sample('plan.pptx')
    const idA =
      '<a16:creationId xmlns:a16="http://schemas.microsoft.com/office/drawing/2014/main" id="{11111111-1111-1111-1111-111111111111}"/>'
    const idB =
      '<a16:creationId xmlns:a16="http://schemas.microsoft.com/office/drawing/2014/main" id="{22222222-2222-2222-2222-222222222222}"/>'
    const withA = withPart(deck, 'ppt/slides/slide1.xml', (xml) =>
      xml.replace(
        '</p:cNvPr>',
        `<a:extLst><a:ext uri="{FF2B5EF4-FFF2-40B4-BE49-F238E27FC236}">${idA}</a:ext></a:extLst></p:cNvPr>`,
      ),
    )
    const withB = withPart(deck, 'ppt/slides/slide1.xml', (xml) =>
      xml.replace(
        '</p:cNvPr>',
        `<a:extLst><a:ext uri="{FF2B5EF4-FFF2-40B4-BE49-F238E27FC236}">${idB}</a:ext></a:extLst></p:cNvPr>`,
      ),
    )
    expect(differentParts(withA, withB)).toEqual([])
    const withTextChange = withPart(withB, 'ppt/slides/slide1.xml', (xml) =>
      xml.replace('사업 계획', '사업 변경'),
    )
    expect(differentParts(withA, withTextChange).map(({ part }) => part)).toEqual([
      'ppt/slides/slide1.xml',
    ])
  })

  it('show a part that is no longer XML', () => {
    const cut = withPart(original, 'word/styles.xml', (xml) => xml.slice(0, -20))
    expect(problemsAddedBySaving(original, cut)[0]!.part).toBe('word/styles.xml')
  })
})

describe('the list of known differences', () => {
  const list = [{ reason: 'the fonts', documents: { 'a.docx': ['pictures: page 1 0.1%'] } }]
  const picture = (what: string) => ({ kind: 'pictures' as const, what })

  it('explains what is on it', () => {
    expect(judge('a.docx', [picture('page 1 0.1%')], list)).toEqual({
      explained: [{ difference: 'pictures: page 1 0.1%', reason: 'the fonts' }],
      problems: [],
    })
  })
  it('hides neither a larger difference nor one in another document', () => {
    expect(judge('a.docx', [picture('page 1 0.4%')], list).problems).toHaveLength(2)
    expect(judge('b.docx', [picture('page 1 0.1%')], list).problems).toHaveLength(1)
  })
  it('says when a difference is gone', () => {
    expect(judge('a.docx', [], list).problems).toEqual([
      'gone, but on the list of known differences: pictures: page 1 0.1%',
    ])
  })
})

describe('a measurement', () => {
  it('fails over the limit, also when the desktop is slower still', () => {
    expect(verdict([120, 110, 130], [500, 510, 520], 100)).toBe('over the limit')
  })
  it('fails when every run is worse than every run of the desktop', () => {
    expect(verdict([60, 61, 62], [40, 45, 50], 100)).toBe('worse than the desktop')
  })
  it('allows slower than desktop when the rule permits it within the limit', () => {
    expect(
      verdict([130, 132, 135], [80, 85, 88], { limit: 150, mayBeSlowerThanDesktop: true }),
    ).toBe('holds')
    expect(
      verdict([160, 162, 165], [80, 85, 88], { limit: 150, mayBeSlowerThanDesktop: true }),
    ).toBe('over the limit')
  })
  it('checks whether memory after garbage collection stops growing', () => {
    expect(verdict([4, 6, 8], [20, 25, 30], { stopsGrowing: true })).toBe('holds')
    expect(verdict([80, 90, 100], [90, 95, 100], { stopsGrowing: true })).toBe('still growing')
  })
  it('does not count a difference smaller than the clock can tell', () => {
    expect(verdict([18.6], [18.3], 50, 8)).toBe('holds')
    expect(verdict([33.4], [16.7], 50, 8)).toBe('worse than the desktop')
  })
  it('is not judged when the runs of the two overlap', () => {
    expect(verdict([46, 48, 50], [40, 45, 47], 100)).toBe('within the spread')
  })
  it('holds under the limit and no worse than the desktop', () => {
    expect(verdict([40, 41, 42], [40, 45, 50], 100)).toBe('holds')
    expect(verdict([40], [], 100)).toBe('holds')
  })
})

describe('the table', () => {
  const run = {
    editor: 'docs' as const,
    pages: 1,
    devicePixelRatio: 2,
    key: 40,
    memory: 200,
    firstParagraphOverLine: 1000,
    download: 5,
  }
  const measured = (browser: object[], desktop: object[] = [run], failures: string[] = []) =>
    table([{ document: 'a.docx', browser, desktop, failures }], false)

  it('holds when every limit does', () => {
    expect(measured([run]).holds).toBe(true)
  })
  it('applies the revised #6 limits to a 120-page rich document', () => {
    const richBrowser = {
      editor: 'docs' as const,
      pages: 120,
      rich: true,
      devicePixelRatio: 2,
      firstParagraph: 900,
      allPages: 2100,
      firstParagraphOverLine: 1700,
      key: 80,
      scrollUntouched: 20,
      scrollTyped: 150,
      scrollLaidOut: 20,
      save: 130,
      memory: 755,
    }
    const richDesktop = {
      ...richBrowser,
      key: 88,
      save: 85,
      memory: 869,
    }
    expect(
      table(
        [{ document: 'long.docx', browser: [richBrowser], desktop: [richDesktop], failures: [] }],
        false,
      ).holds,
    ).toBe(true)
    expect(
      table(
        [
          {
            document: 'long.docx',
            browser: [{ ...richBrowser, key: 100 }],
            desktop: [richDesktop],
            failures: [],
          },
        ],
        false,
      ).holds,
    ).toBe(false)
  })
  it('checks #28 Excel and PowerPoint limits', () => {
    const sheet10mb = {
      editor: 'sheets' as const,
      cells: 1_250_000,
      formulas: 0,
      fileMegabytes: 10.2,
      devicePixelRatio: 2,
      opened: 2400,
      save: 3300,
      memory: 1100,
    }
    expect(
      table(
        [
          {
            document: 'cells-10mb.xlsx',
            browser: [sheet10mb],
            desktop: [{ ...sheet10mb, opened: 1000, save: 2300, memory: 1000 }],
            failures: [],
          },
        ],
        false,
      ).holds,
    ).toBe(true)

    const photos = {
      editor: 'slides' as const,
      slides: 30,
      fileMegabytes: 40,
      devicePixelRatio: 2,
      opened: 2500,
      key: 56,
      slideTyping: 40,
      save: 380,
      memory: 430,
    }
    expect(
      table(
        [
          {
            document: 'pictures-60.pptx',
            browser: [photos],
            desktop: [{ ...photos, opened: 1500, memory: 590 }],
            failures: [],
          },
        ],
        false,
      ).holds,
    ).toBe(true)
  })
  it('fails when the two windows had another scale or another number of pages', () => {
    expect(measured([run], [{ ...run, devicePixelRatio: 1 }]).text).toContain(
      'the runs differ in devicePixelRatio: 1, 2',
    )
    expect(measured([run], [{ ...run, pages: 150 }]).holds).toBe(false)
  })
  it('fails when a run failed, and when a limit was not measured', () => {
    expect(measured([run], [run], ['browser, round 1: covered']).holds).toBe(false)
    expect(measured([{ ...run, key: undefined }]).holds).toBe(false)
    expect(measured([], []).holds).toBe(false)
  })
})
