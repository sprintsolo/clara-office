import type { OpenedPptx } from '@genoffice/pptx-engine'
import { resolveTarget } from '../../../../packages/pptx-engine/src/zip'
import { bookOf, lostFromBook, type Book } from '../workbook'

export type Chart = { xml: string; types: readonly string[]; book?: Book; outside: boolean }

const NOT_WRITTEN_AGAIN: Readonly<Record<string, RegExp>> = {
  'a trend line': /<c:trendline>/g,
  'error bars': /<c:errBars>/g,
  'up and down bars': /<c:upDownBars>/g,
  'shapes drawn on it': /<c:userShapes\b/g,
  'a link to a pivot table': /<c:pivotSource>/g,
  'categories in several levels': /<c:multiLvlStrRef>/g,
  'a data label with its own text': /<c:dLbl>(?:(?!<\/c:dLbl>)[\s\S])*<c:rich>/g,
}
const amountOf = (pattern: RegExp, xml: string) => xml.match(pattern)?.length ?? 0

export function chartOf(
  { archive }: OpenedPptx,
  slide: string,
  element: string,
): Chart | undefined {
  const [, id] = /<(?:c|cx):chart\b[^>]*\br:id="([^"]+)"/.exec(element) ?? []
  const target = id && archive.readRels(slide).get(id)?.target
  if (!target) return
  const part = resolveTarget(slide, target)
  const xml = archive.readText(part) ?? ''
  const [, data] = /<c(?:x)?:externalData\b[^>]*\br:id="([^"]+)"/.exec(xml) ?? []
  const link = data ? archive.readRels(part).get(data) : undefined
  const outside = link?.targetMode === 'External'
  const bytes = link && !outside && archive.entries.get(resolveTarget(part, link.target))
  return {
    xml,
    types: [...new Set(xml.match(/<c:\w+Chart>/g))],
    ...(bytes && /\.xls[xm]$/.test(link.target) && { book: bookOf(bytes) }),
    outside,
  }
}

export function leftOut(before: Chart, after: Chart, newKind: boolean): string | undefined {
  const own = Object.entries(NOT_WRITTEN_AGAIN).find(
    ([, pattern]) => amountOf(pattern, after.xml) < amountOf(pattern, before.xml),
  )
  if (own) return own[0]
  if (!newKind && before.types.some((type) => !after.types.includes(type)))
    return `a part of the type ${before.types.join(' ').replace(/[<>]|c:/g, '')}`
  if (before.outside && !after.outside) return 'its data in a workbook outside this file'
  const [had, has] = [before.book, after.book]
  return had && has ? lostFromBook(before.xml, had, has) : undefined
}
