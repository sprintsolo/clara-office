import { scanBody } from '../../../../../packages/docx-engine/src/scan'
import { defaultSectPrXml } from '../../../../../packages/docx-engine/src/section'
import { addContentTypeOverride } from '../../../../../packages/pptx-engine/src/part-registry'
import { relative, setText } from '../../append/parts'
import { flagOn, OFFICE, W, type First, type Second } from './files'
import {
  attrsOf,
  child,
  childrenOf,
  flag,
  make,
  nameOf,
  parse,
  putInOrder,
  remove,
  root,
  SECTION,
  setAttribute,
  valueIn,
  visit,
  write,
  type XNode,
} from './xml'

const KINDS = ['header', 'footer'] as const
type Kind = (typeof KINDS)[number]
type Page = 'default' | 'first' | 'even'
const ODD_AND_EVEN = 'w:evenAndOddHeaders'
export const OF_FIRST = 'first:'

export function sectionsOf(body: XNode): XNode[] {
  const found: XNode[] = []
  visit(childrenOf(body), (node, name) => {
    if (name === 'w:sectPr') found.push(node)
    return name !== 'w:sectPrChange' && name !== 'w:txbxContent' && name !== 'w:sectPr'
  })
  return found
}

const referencesOf = (section: XNode, kind: Kind) =>
  childrenOf(section).filter((node) => nameOf(node) === `w:${kind}Reference`)
const referenceOf = (section: XNode, kind: Kind, page: Page) =>
  referencesOf(section, kind).find((node) => (attrsOf(node)['w:type'] ?? 'default') === page)
const idOf = (reference: XNode | undefined) => reference && attrsOf(reference)['r:id']

function refer(section: XNode, kind: Kind, page: Page, id: string): void {
  const node = make(`w:${kind}Reference`, { 'w:type': page, 'r:id': id })
  const inside = childrenOf(section)
  const last = inside.findLastIndex((each) =>
    /^w:(?:header|footer)Reference$/.test(nameOf(each) ?? ''),
  )
  inside.splice(last + 1, 0, node)
}

/** Where a file has the same header on all pages, one with other even pages has to say so. */
function evenLikeOdd(sections: readonly XNode[]): void {
  const shown: Partial<Record<Kind, string>> = {}
  for (const section of sections)
    for (const kind of KINDS) {
      shown[kind] = idOf(referenceOf(section, kind, 'default')) ?? shown[kind]
      const even = referenceOf(section, kind, 'even')
      if (even) remove(childrenOf(section), even)
      if (shown[kind] !== undefined) refer(section, kind, 'even', shown[kind])
    }
}

function blankPart(first: First, kind: Kind): string {
  let number = 1
  while (first.archive.has(`word/${kind}${number}.xml`)) number++
  const part = `word/${kind}${number}.xml`
  const element = kind === 'header' ? 'w:hdr' : 'w:ftr'
  setText(
    first.archive,
    part,
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<${element} xmlns:w="${W}"><w:p/></${element}>`,
  )
  addContentTypeOverride(
    first.archive,
    part,
    `application/vnd.openxmlformats-officedocument.wordprocessingml.${kind}+xml`,
  )
  const [id] = first.link(first.main, [
    { type: `${OFFICE}/${kind}`, target: relative(first.main, part) },
  ])
  return OF_FIRST + id!
}

const NOTES = [
  ['w:footnotePr', 'decimal'],
  ['w:endnotePr', 'lowerRoman'],
] as const

/** How notes are numbered is said once for a file, and a section can say otherwise. */
function settleNotes(ours: XNode[] | undefined, theirs: XNode[] | undefined, sections: XNode[]) {
  for (const [name, usual] of NOTES) {
    const said = (settings: XNode[] | undefined) => {
      const notes = settings && child(root(settings), name)
      return {
        'w:numFmt': valueIn(notes, 'w:numFmt') ?? usual,
        'w:numRestart': valueIn(notes, 'w:numRestart') ?? 'continuous',
        'w:numStart': valueIn(notes, 'w:numStart') ?? '1',
      }
    }
    const [here, there] = [said(ours), said(theirs)]
    const goesOn = there['w:numRestart'] === 'continuous'
    for (const each of ['w:numFmt', 'w:numRestart', 'w:numStart'] as const) {
      if (here[each] === there[each] || (each === 'w:numStart' && goesOn)) continue
      for (const section of sections) {
        const notes = child(section, name) ?? putInOrder(section, make(name), SECTION)
        if (!child(notes, each))
          putInOrder(notes, flag(each, there[each]), [
            'w:pos',
            'w:numFmt',
            'w:numStart',
            'w:numRestart',
          ])
      }
    }
  }
}

export function joinSections(first: First, second: Second): void {
  const body = second.body
  if (!childrenOf(body).some((node) => nameOf(node) === 'w:sectPr'))
    childrenOf(body).push(...parse(defaultSectPrXml()))
  const theirs = sectionsOf(body)
  const ours = firstSections(first)
  const settings = {
    ours: first.part('settings') && parse(first.textOf('settings')),
    theirs: second.treeOf('settings'),
  }
  settleNotes(settings.ours || undefined, settings.theirs, theirs)

  const even = {
    ours: flagOn(settings.ours || undefined, ODD_AND_EVEN),
    theirs: flagOn(settings.theirs, ODD_AND_EVEN),
  }
  if (even.ours && !even.theirs) evenLikeOdd(theirs)
  if (!even.ours && even.theirs) {
    evenLikeOdd(ours.map(({ node }) => node))
    first.setting(ODD_AND_EVEN, `<${ODD_AND_EVEN}/>`, second)
  }
  const pages: Page[] = [
    'default',
    'first',
    ...(even.ours || even.theirs ? (['even'] as const) : []),
  ]
  const [start] = theirs
  for (const kind of KINDS) {
    let blank: string | undefined
    for (const page of pages) {
      const inherits = ours.some(({ node }) => referenceOf(node, kind, page))
      if (!inherits || referenceOf(start!, kind, page)) continue
      blank ??= blankPart(first, kind)
      refer(start!, kind, page, blank)
    }
  }

  for (const section of theirs) {
    const printer = child(section, 'w:printerSettings')
    if (printer) remove(childrenOf(section), printer)
  }
  const type = child(start, 'w:type') ?? putInOrder(start!, make('w:type'), SECTION)
  if (!/^(?:odd|even)Page$/.test(attrsOf(type)['w:val'] ?? ''))
    setAttribute(type, 'w:val', 'nextPage')
  closeFirst(first, ours)
}

type Section = { node: XNode; was: string; from: number; to: number }
const MARK =
  /^w:(?:bookmark|comment|perm|move\w+|customXml\w+)(?:Range)?(?:Start|End)$|^w:proofErr$/

function firstSections(first: First): Section[] {
  const xml = first.text(first.main)
  const hidden = xml.replace(/<w:sectPrChange\b[\s\S]*?<\/w:sectPrChange>/g, (whole) =>
    ' '.repeat(whole.length),
  )
  return [...hidden.matchAll(/<w:sectPr(?=[\s/>])[^>]*?(?:\/>|>[\s\S]*?<\/w:sectPr>)/g)].map(
    ({ index, 0: { length } }) => {
      const [node] = parse(xml.slice(index, index + length))
      return { node: node!, was: write([node!]), from: index, to: index + length }
    },
  )
}

/** The setup of the last section stands in its last paragraph as soon as another section follows. */
function closeFirst(first: First, sections: readonly Section[]): void {
  first.change(first.main, (xml) => {
    let changed = xml
    for (const { node, was, from, to } of sections.toReversed()) {
      const now = write([node])
      if (now !== was) changed = changed.slice(0, from) + now + changed.slice(to)
    }
    const { elements, bodyContentEnd } = scanBody(changed)
    const last = elements.at(-1)
    const setup =
      last?.name === 'w:sectPr' ? changed.slice(last.start, last.end) : defaultSectPrXml()
    const [end, rest] =
      last?.name === 'w:sectPr' ? [last.start, last.end] : [bodyContentEnd, bodyContentEnd]
    const closing = elements.findLast(({ name }) => name !== 'w:sectPr' && !MARK.test(name))
    const paragraph =
      closing?.name === 'w:p' ? changed.slice(closing.start, closing.end) : undefined
    if (paragraph === undefined || /<w:sectPr[\s/>]/.test(paragraph) || isHiddenBySetup(paragraph))
      return changed.slice(0, end) + lowestParagraphWith(setup) + changed.slice(rest)
    return (
      changed.slice(0, closing!.start) +
      withSetup(paragraph, setup) +
      changed.slice(closing!.end, end) +
      changed.slice(rest)
    )
  })
}

/** Of a paragraph with no text that holds the setup of its section, GenOffice reads a plain picture only. */
const isHiddenBySetup = (paragraph: string) =>
  !/<w:t(?:\s[^>]*)?>[^<]*[^<\s]/.test(
    paragraph.replace(/<w:txbxContent\b[\s\S]*<\/w:txbxContent>/g, ''),
  ) &&
  /<w:(?:object|pict|fldSimple|fldChar|ins|del|moveFrom|moveTo|pPrChange|rPrChange)[\s/>]|<m:oMath|<a:graphicData\b(?![^>]*\/picture")/.test(
    paragraph,
  )

const lowestParagraphWith = (setup: string) =>
  `<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="20" w:lineRule="exact"/><w:rPr><w:sz w:val="2"/><w:szCs w:val="2"/></w:rPr>${setup}</w:pPr></w:p>`

function withSetup(paragraph: string, setup: string): string {
  const [open = ''] = /^<w:p(?:"[^"]*"|'[^']*'|[^"'>])*>/.exec(paragraph) ?? []
  if (open.endsWith('/>')) return `${open.slice(0, -2)}><w:pPr>${setup}</w:pPr></w:p>`
  const rest = paragraph.slice(open.length)
  const [properties] = /^\s*<w:pPr(?=[\s/>])[^>]*>/.exec(rest) ?? []
  if (properties === undefined) return `${open}<w:pPr>${setup}</w:pPr>${rest}`
  if (properties.endsWith('/>'))
    return `${open}${properties.slice(0, -2)}>${setup}</w:pPr>${rest.slice(properties.length)}`
  const end = rest.search(/<w:pPrChange\b|<\/w:pPr>/)
  return open + rest.slice(0, end) + setup + rest.slice(end)
}
