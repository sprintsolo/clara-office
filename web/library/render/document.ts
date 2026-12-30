import { posix } from 'node:path'
import { readSections, type Block, type ParsedDoc, type SectionInfo } from '@genoffice/docx-engine'
import { strFromU8, unzipSync } from 'fflate'
import {
  effectiveHfRefs,
  hfVariantOf,
  pageNumbers,
} from '../../../apps/docs/src/renderer/pagination-hf'
import type { Place, WordPlace } from './contract'
import { isEastAsian, plain, type Lettering } from './fonts'
import type { Letters, Sheet, Story } from './sheets'

const RELATIONSHIPS = 'word/_rels/document.xml.rels'
export const COMMENTS = 'word/comments.xml'
export const NOTES = { footnotes: 'word/footnotes.xml', endnotes: 'word/endnotes.xml' }
/** GenOffice puts one of these after the fonts for Latin letters, and before the East Asian ones. */
const END_OF_LATIN = ['Latin Sans GO', 'Latin Serif GO']

type TextParts = Map<string, string>

export function textParts(source: Uint8Array): { names: Set<string>; texts: TextParts } {
  const names = new Set<string>()
  const files = unzipSync(source, {
    filter: ({ name }) => !!names.add(name) && /^word\/.*\.(?:xml|rels)$/.test(name),
  })
  const texts = Object.entries(files).map(([name, bytes]) => [name, strFromU8(bytes)] as const)
  return { names, texts: new Map(texts) }
}

const readable = (value: string) =>
  value.replace(
    /&(amp|quot|apos|lt|gt);/g,
    (_, name: string) => ({ amp: '&', quot: '"', apos: "'", lt: '<', gt: '>' })[name]!,
  )

export function fontsNamedIn(texts: TextParts): Set<string> {
  const name = /\s(?:w:(?:ascii|hAnsi|eastAsia|cs)|typeface)\s*=\s*(?:"([^"<]*)"|'([^'<]*)')/g
  return new Set(
    [...texts.values()].flatMap((xml) =>
      [...xml.matchAll(name)].map(([, double, single]) => plain(readable(double ?? single!))),
    ),
  )
}

export function letteringsOf({ text, ...style }: Letters, named: ReadonlySet<string>): Lettering[] {
  const families = style.family.split(',').map((name) => name.trim().replace(/^["']|["']$/g, ''))
  const end = families.findIndex((name) => END_OF_LATIN.includes(name))
  const [latin, eastAsian] =
    end < 0 ? [families, families] : [families.slice(0, end), families.slice(end)]
  const letters = [...text]
  return [
    { of: eastAsian, text: letters.filter(isEastAsian).join('') },
    { of: latin, text: letters.filter((letter) => !isEastAsian(letter)).join('') },
  ].flatMap(({ of, text }) => {
    const wanted = of.find((name) => named.has(plain(name)))
    return text && wanted ? [{ ...style, wanted, text }] : []
  })
}

export function headerParts(texts: TextParts): Map<string, string> {
  const relationships = texts.get(RELATIONSHIPS)?.match(/<Relationship\s[^<>]*>/g) ?? []
  const read = (xml: string, field: string) =>
    new RegExp(`\\s${field}\\s*=\\s*["']([^"']*)["']`).exec(xml)?.[1] ?? ''
  return new Map(
    relationships
      .filter((xml) => /\/(?:header|footer)$/.test(read(xml, 'Type')))
      .map((xml) => {
        const target = posix.resolve('/word', readable(read(xml, 'Target')))
        return [read(xml, 'Id'), target.slice(1)]
      }),
  )
}

function sectionsInUse(parsed: ParsedDoc, blocks: readonly Block[]): SectionInfo[] {
  const deleted = new Set(
    blocks.filter(({ paraMarkDel }) => paraMarkDel).map(({ docxIndex }) => docxIndex),
  )
  const all = readSections(parsed)
  const used: SectionInfo[] = []
  let begun: number | undefined
  for (const section of all) {
    const firstBlockIndex = begun ?? section.firstBlockIndex
    const isJoined = section !== all.at(-1) && deleted.has(section.lastBlockIndex)
    begun = isJoined ? firstBlockIndex : undefined
    if (!isJoined) used.push({ ...section, firstBlockIndex })
  }
  return used
}

export function partsOfSheets(
  parsed: ParsedDoc,
  blocks: readonly Block[],
  sheets: readonly Sheet[],
  headers: ReadonlyMap<string, string>,
): Record<Story, string | undefined>[] {
  const sections = sectionsInUse(parsed, blocks)
  const refs = effectiveHfRefs(sections)
  const numbers = pageNumbers(
    sheets.map(({ section }) => ({ section, start: 0, end: 0 })),
    sections,
  )
  return sheets.map(({ section }, page) => {
    const { titlePg, firstBlockIndex } = sections[section]!
    const before = sheets[page - 1]
    const hasBegun = before?.blocks.some((block) => blocks[block]!.docxIndex! >= firstBlockIndex)
    const isFirst = before?.section !== section && !hasBegun
    const variant = hfVariantOf(titlePg, isFirst, !!parsed.evenAndOddHeaders, numbers[page]!)
    const { header, footer } = refs[section]!
    return {
      header: headers.get(header[variant] ?? ''),
      footer: headers.get(footer[variant] ?? ''),
      ...NOTES,
    }
  })
}

const widthOf = (row: readonly { colSpan?: number }[]) =>
  row.reduce((sum, { colSpan = 1 }) => sum + colSpan, 0)

export function isInFile(blocks: readonly Block[], { block, row, col }: WordPlace): boolean {
  if (!blocks[block]) return false
  if (row === undefined && col === undefined) return true
  const rows = blocks[block].table?.rows ?? []
  const cells = row === undefined ? rows : rows.slice(row, row + 1)
  return (
    cells.length > 0 &&
    (col === undefined ||
      (Number.isInteger(col) && col >= 0 && cells.some((each) => col < widthOf(each))))
  )
}

const REFERENCES: Readonly<Record<string, string>> = {
  [COMMENTS]: 'comment(?:Reference|RangeStart)',
  [NOTES.footnotes]: 'footnoteReference',
  [NOTES.endnotes]: 'endnoteReference',
}

export const hasEntry = (xml: string, id: string) =>
  [...xml.matchAll(/<w:(?:comment|footnote|endnote)\s[^<>]*?\bw:id\s*=\s*["']([^"']*)["']/g)].some(
    ([, found]) => found === id,
  )

export function blocksReferringTo(blocks: readonly Block[], part: string, id?: string): number[] {
  const mark = new RegExp(`<w:${REFERENCES[part]}\\b[^<>]*\\sw:id\\s*=\\s*["']([^"']*)["']`, 'g')
  return [...blocks.entries()].flatMap(([block, { originalXml }]) =>
    [...(originalXml ?? '').matchAll(mark)].some(([, found]) => id === undefined || found === id)
      ? [block]
      : [],
  )
}

export function hasHiddenText({ originalXml, ...block }: Block): boolean {
  const HIDDEN = /<w:vanish(?:\s*\/>|\s+w:val=["'](?:1|true|on)["'])/
  const runs = originalXml?.split(/<w:r(?=[\s>])/).map((xml) => xml.split('</w:r>')[0]!) ?? []
  if (runs.some((run) => HIDDEN.test(run) && /<w:t[\s>]/.test(run))) return true
  const holds = (value: unknown): boolean =>
    typeof value === 'object' &&
    value !== null &&
    (('vanish' in value && value.vanish === true && 'text' in value && !!value.text) ||
      Object.values(value).some(holds))
  return holds(block)
}

export function commentsLeftOut(
  { comments }: ParsedDoc,
  blocks: readonly Block[],
  shown: readonly string[],
): Place[] {
  const MARK = /<w:comment(?:Reference|RangeStart)\b[^<>]*\sw:id\s*=\s*["']([^"']*)["']/g
  const blockOf = new Map(
    blocks.flatMap(({ originalXml }, block) =>
      [...(originalXml ?? '').matchAll(MARK)].map(([, id]) => [id!, block] as const),
    ),
  )
  return comments
    .filter(({ text }) => !shown.some((bubble) => bubble.includes(text)))
    .map(({ id }) => (blockOf.has(id) ? { block: blockOf.get(id)! } : { part: COMMENTS }))
}
