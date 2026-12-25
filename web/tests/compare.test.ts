import { strToU8, unzipSync, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { sample } from './browser/editor'
import { differentParts, layoutDifferences } from './compare/differences'
import type { Layout, Line } from './compare/layout'
import { problemsAddedBySaving } from './compare/schema'
import { verdict } from './compare/table'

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
    expect(layoutDifferences(layout(text), layout(moved))).toEqual([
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

describe('a measurement', () => {
  it('fails over the limit, also when the desktop is slower still', () => {
    expect(verdict([120, 110, 130], [500, 510, 520], 100)).toBe('over the limit')
  })
  it('fails when every run is worse than every run of the desktop', () => {
    expect(verdict([60, 61, 62], [40, 45, 50], 100)).toBe('worse than the desktop')
  })
  it('is not judged when the runs of the two overlap', () => {
    expect(verdict([46, 48, 50], [40, 45, 47], 100)).toBe('within the spread')
  })
  it('holds under the limit and no worse than the desktop', () => {
    expect(verdict([40, 41, 42], [40, 45, 50], 100)).toBe('holds')
    expect(verdict([40], [], 100)).toBe('holds')
  })
})
