import {
  fieldSwitchArg,
  formatFieldInstruction,
  parseFieldInstruction,
} from '../../../../../packages/docx-engine/src/field-switches'
import {
  parseSeqInstruction,
  seqFieldsOfXml,
} from '../../../../../packages/docx-engine/src/seq-fields'
import { escapeXmlAttr, escapeXmlText } from '../../../../../packages/docx-engine/src/xml-utils'
import { decodeXmlText as plain } from '../../../../../packages/docx-engine/src/zotero-doc-props'
import { relsPathFor } from '../../../../../packages/pptx-engine/src/zip'
import { setText } from '../../append/parts'
import { CannotAppend } from '../../append/refusal'
import type { First, Second } from './files'
import type { JoinedMarks } from './marks'
import {
  all,
  attrsOf,
  child,
  childrenOf,
  make,
  nameOf,
  parse,
  remove,
  setAttribute,
  visit,
  type XNode,
} from './xml'

export const OF_THE_FILE: ReadonlySet<string> = new Set([
  'TITLE',
  'SUBJECT',
  'AUTHOR',
  'KEYWORDS',
  'COMMENTS',
  'LASTSAVEDBY',
  'INFO',
  'DOCPROPERTY',
  'DOCVARIABLE',
  'FILENAME',
  'FILESIZE',
  'TEMPLATE',
  'CREATEDATE',
  'SAVEDATE',
  'PRINTDATE',
  'EDITTIME',
  'REVNUM',
  'NUMCHARS',
  'NUMWORDS',
  'CITATION',
  'BIBLIOGRAPHY',
])
/** These gather from the whole file, unless a bookmark says from where. */
const GATHERING = new Set(['TOC', 'INDEX', 'TOA'])
export const WHOLE = '_Appended'

type Piece = { node: XNode; among: XNode[] }
type Part = { text: string; say(text: string): void }
/** An instruction has several parts when other fields stand in it. */
type Field = { parts: Part[]; from: XNode; to: XNode; unlink(): void }

function complexFields(tree: XNode[], fields: Map<XNode, Field>, touched: Set<XNode[]>): void {
  type Open = {
    begin: Piece
    before: Piece[]
    own: XNode[]
    nested: boolean
    separate?: Piece
  }
  const open: Open[] = []
  const close = (end: Piece) => {
    const field = open.pop()
    if (!field) return
    const { begin, before, own, nested, separate } = field
    const isInCode = open.some((outer) => !outer.separate)
    const whole = (nodes: readonly XNode[]): Part => ({
      text: nodes.map(textOf).join(''),
      say: (text) => nodes.forEach((node, at) => write(node, at ? '' : text)),
    })
    fields.set(begin.node, {
      from: begin.node,
      to: end.node,
      parts: nested ? own.map((node) => whole([node])) : [whole(own)],
      unlink() {
        if (isInCode)
          throw new CannotAppend(
            'a field about its file, such as its author, stands inside another field and would tell of the first file.',
          )
        for (const { node, among } of [begin, ...before, ...(separate ? [separate] : []), end]) {
          remove(among, node)
          touched.add(among)
        }
      },
    })
  }
  visit(tree, (run, name) => {
    if (name !== 'w:r') return
    const among = childrenOf(run)
    for (const node of among.slice()) {
      const kind = nameOf(node)
      if (kind === 'w:rPr') continue
      const type = kind === 'w:fldChar' ? attrsOf(node)['w:fldCharType'] : undefined
      const top = open.at(-1)
      if (type === 'separate' && top) {
        top.separate = { node, among }
        for (const outer of open.slice(0, -1))
          if (!outer.separate) outer.before.push({ node, among })
        continue
      }
      if (type === 'end') {
        close({ node, among })
        for (const outer of open) if (!outer.separate) outer.before.push({ node, among })
        continue
      }
      for (const outer of open) if (!outer.separate) outer.before.push({ node, among })
      if (type === 'begin') {
        if (top && !top.separate) top.nested = true
        open.push({ begin: { node, among }, before: [], own: [], nested: false })
      } else if (/^w:(?:del)?[iI]nstrText$/.test(kind ?? '') && top && !top.separate)
        top.own.push(node)
    }
  })
}

const textOf = (node: XNode) =>
  plain(
    childrenOf(node)
      .map((each) => (each['#text'] as string | undefined) ?? '')
      .join(''),
  )
function write(node: XNode, text: string): void {
  setAttribute(node, 'xml:space', 'preserve')
  childrenOf(node).splice(0, Infinity, { '#text': escapeXmlText(text) })
}

function fieldsIn(tree: XNode[], touched: Set<XNode[]>): Field[] {
  const found = new Map<XNode, Field>()
  complexFields(tree, found, touched)
  const inOrder: Field[] = []
  visit(tree, (node, name, among) => {
    const field = found.get(node)
    if (field) inOrder.push(field)
    if (name !== 'w:fldSimple') return
    inOrder.push({
      from: node,
      to: node,
      parts: [
        {
          text: plain(attrsOf(node)['w:instr'] ?? ''),
          say: (text) => setAttribute(node, 'w:instr', escapeXmlAttr(text)),
        },
      ],
      unlink: () => among.splice(among.indexOf(node), 1, ...childrenOf(node)),
    })
  })
  return inOrder
}

const keywordOf = ({ parts }: Field) =>
  /^\s*(\S+)/.exec(parts[0]?.text ?? '')?.[1]?.toUpperCase() ?? ''

export function fieldsAboutFile(blocks: readonly string[]) {
  const blockOf = new Map<XNode, number>()
  const trees = blocks.map((xml, at) => {
    const tree = /<w:(?:fldSimple|fldChar)\b/.test(xml) ? parse(xml) : []
    visit(tree, (node, name) => {
      if (name.startsWith('w:fld')) blockOf.set(node, at)
    })
    return tree
  })
  const found = blocks.map(() => ({ begins: 0, isInside: false }))
  for (const field of fieldsIn(trees.flat(), new Set())) {
    if (!OF_THE_FILE.has(keywordOf(field))) continue
    const [from, to] = [blockOf.get(field.from)!, blockOf.get(field.to)!]
    found[from]!.begins++
    for (const each of found.slice(from, to + 1)) each.isInside = true
  }
  return found
}

type Names = { bookmarks: ReadonlyMap<string, string>; styles: ReadonlyMap<string, string> }

const WORD = /"(?:[^"\\]|\\.)*"|[^\s"]+/g
/** Word reads the name of a bookmark behind these keywords or switches, and as a field of its own. */
const BOOKMARK_AT: Readonly<Record<string, number | RegExp>> = {
  REF: 1,
  PAGEREF: 1,
  NOTEREF: 1,
  GOTOBUTTON: 1,
  ASK: 1,
  SET: 1,
  SEQ: 2,
  HYPERLINK: /^\\l$/i,
  TOC: /^\\b$/i,
  INDEX: /^\\b$/i,
  TOA: /^\\b$/i,
}
const FIELD_NAMES = new Set(
  'ADDRESSBLOCK ADVANCE AUTHOR AUTONUM AUTONUMLGL AUTONUMOUT AUTOTEXT AUTOTEXTLIST BARCODE COMMENTS CREATEDATE DATABASE DATE DDE DDEAUTO DISPLAYBARCODE DOCPROPERTY DOCVARIABLE EDITTIME EMBED EQ FILENAME FILESIZE FILLIN FORMCHECKBOX FORMDROPDOWN FORMTEXT GREETINGLINE IMPORT INCLUDE INCLUDEPICTURE INCLUDETEXT INFO KEYWORDS LASTSAVEDBY LINK LISTNUM MACROBUTTON MERGEBARCODE MERGEFIELD MERGEREC MERGESEQ NEXT NUMCHARS NUMPAGES NUMWORDS PAGE PRINT PRINTDATE PRIVATE QUOTE RD REVNUM SAVEDATE SECTION SECTIONPAGES SHAPE STYLEREF SUBJECT SYMBOL TA TC TEMPLATE TIME TITLE USERADDRESS USERINITIALS USERNAME XE'.split(
    ' ',
  ),
)
const COMPUTES = /^(?:=.*|IF|COMPARE|NEXTIF|SKIPIF)$/

function withBookmarks(instruction: string, keyword: string, { bookmarks }: Names): string {
  const now = (name: string) => bookmarks.get(name.toLowerCase())
  const leadsAway = keyword === 'HYPERLINK' && /^\s*\S+\s+(?!"")[^\s\\]/.test(instruction)
  const place = leadsAway ? undefined : BOOKMARK_AT[keyword]
  let at = -1
  let last = ''
  return instruction.replace(WORD, (word) => {
    at++
    const isNamed = typeof place === 'number' ? at === place : !!place?.test(last)
    last = word
    if (COMPUTES.test(keyword))
      return word.startsWith('"')
        ? word
        : word.replace(/[\p{L}_][\p{L}\p{N}_]*/gu, (name) => now(name) ?? name)
    const isWhole = at === 0 && !(keyword in BOOKMARK_AT) && !FIELD_NAMES.has(keyword)
    if (!isNamed && !isWhole) return word
    const name = now(word.replaceAll('"', ''))
    if (name === undefined) return word
    return word.startsWith('"') ? `"${name}"` : name
  })
}

const headingNow = (styles: Names['styles'], level: string) =>
  [...styles].find(([name]) => name.toLowerCase() === `heading ${level}`)?.[1]
const styleNow = (styles: Names['styles'], said: string) =>
  [...styles].find(([name]) => name.toLowerCase() === said.trim().toLowerCase())?.[1]

function withStyles(instruction: string, keyword: string, { styles }: Names): string {
  if (!styles.size) return instruction
  if (keyword === 'STYLEREF')
    return instruction.replace(
      /(STYLEREF\s+)("[^"]*"|[^\s"\\]+)/i,
      (whole, before: string, said: string) => {
        const name = said.replace(/^"|"$/g, '')
        const now = /^[1-9]$/.test(name) ? headingNow(styles, name) : styleNow(styles, name)
        return now === undefined ? whole : `${before}"${now}"`
      },
    )
  if (keyword !== 'TOC') return instruction
  const parsed = parseFieldInstruction(instruction)
  const listed = fieldSwitchArg(parsed, 't')
  const separator = listed?.includes(';') && !listed.includes(',') ? ';' : ','
  const own = (listed ?? '').split(separator).filter((part) => part.trim())
  const names = own.map((part) => styleNow(styles, part) ?? part)
  const byName = ['t', 'c', 'f', 'u', 'a'].some(
    (name) => fieldSwitchArg(parsed, name) !== undefined,
  )
  const range = fieldSwitchArg(parsed, 'o') ?? (byName ? undefined : '1-9')
  if (range !== undefined) {
    const [from = 1, to = from] = (range.match(/\d+/g) ?? ['1', '9']).map(Number)
    for (let level = from; level <= to; level++) {
      const now = headingNow(styles, `${level}`)
      if (now !== undefined) names.push(now, `${level}`)
    }
  }
  if (names.join() === own.join()) return instruction
  const rest = parsed.switches.filter(({ name }) => name !== 't')
  return formatFieldInstruction({
    ...parsed,
    switches: [...rest, { name: 't', arg: names.join(separator) }],
  })
}

export function settleFields(
  first: First,
  second: Second,
  { bookmarks, freeBookmark }: JoinedMarks,
  styles: ReadonlyMap<string, string>,
): void {
  const names: Names = {
    bookmarks: new Map(
      [...bookmarks].flatMap(([was, now]) => (was === now ? [] : [[was.toLowerCase(), now]])),
    ),
    styles,
  }
  const counted = new Set(
    seqFieldsOfXml(first.text(first.main)).flatMap(
      ({ instr }) => parseSeqInstruction(instr)?.id.toLowerCase() ?? [],
    ),
  )
  let whole: ReturnType<typeof freeBookmark> | undefined
  for (const story of second.stories) {
    const tree = second.tree(story)
    const touched = new Set<XNode[]>()
    for (const field of fieldsIn(tree, touched)) {
      const { parts, unlink } = field
      const keyword = keywordOf(field)
      if (OF_THE_FILE.has(keyword)) {
        unlink()
        continue
      }
      for (const [at, { text, say }] of parts.entries()) {
        let now = withStyles(withBookmarks(text, keyword, names), keyword, names)
        const isLast = at === parts.length - 1
        if (isLast && GATHERING.has(keyword) && !/\\b\b/i.test(now)) {
          whole ??= freeBookmark(WHOLE)
          now = `${now.trimEnd()} \\b ${whole.name} `
        }
        const sequence = isLast && keyword === 'SEQ' ? parseSeqInstruction(now) : null
        const isFirst = sequence && !sequence.repeat && counted.delete(sequence.id.toLowerCase())
        if (isFirst && sequence.restart === null) now = `${now.trimEnd()} \\r 1 `
        if (now !== text) say(now)
      }
    }
    dropEmptyRuns(tree, touched)
    for (const link of all(tree, 'w:hyperlink')) {
      const { 'w:anchor': said = '', 'r:id': address } = attrsOf(link)
      const anchor = names.bookmarks.get(plain(said).toLowerCase())
      if (anchor !== undefined && address === undefined)
        setAttribute(link, 'w:anchor', escapeXmlAttr(anchor))
    }
    followLinks(second, story, names.bookmarks)
  }
  if (whole) markWhole(second, whole)
}

function followLinks({ archive }: Second, story: string, bookmarks: Names['bookmarks']): void {
  const part = relsPathFor(story)
  const links = archive.readText(part)
  if (links === null) return
  const now = links.replace(/(\sTarget=["']#)([^"']+)/g, (whole, before: string, name: string) => {
    const found = bookmarks.get(plain(name).toLowerCase())
    return found === undefined ? whole : before + escapeXmlAttr(found)
  })
  if (now !== links) setText(archive, part, now)
}

const dropEmptyRuns = (tree: XNode[], touched: ReadonlySet<XNode[]>) =>
  visit(tree, (node, name, among) => {
    if (name !== 'w:r') return
    const inside = childrenOf(node)
    if (touched.has(inside) && inside.every((each) => nameOf(each) === 'w:rPr')) remove(among, node)
  })

function markWhole(second: Second, { name, id }: { name: string; id: string }): void {
  const paragraphs: XNode[] = []
  visit([second.body], (node, kind) => {
    if (kind === 'w:txbxContent') return false
    if (kind === 'w:p') paragraphs.push(node)
  })
  const [from, to] = [paragraphs[0], paragraphs.at(-1)]
  if (!from || !to) return
  childrenOf(from).splice(
    +!!child(from, 'w:pPr'),
    0,
    make('w:bookmarkStart', { 'w:id': id, 'w:name': name }),
  )
  childrenOf(to).push(make('w:bookmarkEnd', { 'w:id': id }))
}
