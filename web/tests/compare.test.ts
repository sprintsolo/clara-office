import { strToU8, unzipSync, zipSync } from 'fflate'
import { PNG } from 'pngjs'
import { describe, expect, it } from 'vitest'
import { sample } from './browser/editor'
import { differentParts, layoutDifferences } from './compare/differences'
import { judge } from './compare/known'
import type { Layout, Line } from './compare/layout'
import { pictureDifference } from './compare/pictures'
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
})

describe('two saved files', () => {
  const original = sample('report.docx')
  const withPart = (name: string, change: (xml: string) => string) => {
    const parts = unzipSync(original)
    parts[name] = strToU8(change(new TextDecoder().decode(parts[name])))
    return Buffer.from(zipSync(parts))
  }

  it('are compared part by part', () => {
    expect(differentParts(original, original)).toEqual([])
    const changed = differentParts(
      original,
      withPart('word/styles.xml', (xml) => xml.replace('heading 1', 'heading 9')),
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

  it('show the schema problems that saving added and no others', () => {
    const wrong = (xml: string) => xml.replace('<w:jc w:val="center"/>', '<w:jc w:val="nowhere"/>')
    const damaged = withPart('word/document.xml', wrong)
    expect(problemsAddedBySaving(original, original)).toEqual([])
    expect(problemsAddedBySaving(damaged, damaged)).toEqual([])
    const added = problemsAddedBySaving(original, damaged)
    expect(added.map(({ part }) => part)).toContain('word/document.xml')
    expect(added[0]!.message).toContain('nowhere')
  })

  it('show a part that is no longer XML', () => {
    const cut = withPart('word/styles.xml', (xml) => xml.slice(0, -20))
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
