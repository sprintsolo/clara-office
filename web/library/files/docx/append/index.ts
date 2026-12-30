import {
  bindUnboundPrefixes,
  ignorePrefix,
} from '../../../../../packages/docx-engine/src/xml-namespaces'
import { linkedFrom, packed, PartsCopy, relative } from '../../append/parts'
import { partOf } from '../../links'
import { joinDivisions } from './divisions'
import { settleFields } from './fields'
import { namespacesOf, openTag, withLast, type First, type Link, type Second } from './files'
import { joinFonts } from './fonts'
import { joinLists } from './lists'
import { joinMarks } from './marks'
import { joinNotes } from './notes'
import { joinSections, OF_FIRST } from './sections'
import { joinStyles, sayDefaults } from './styles'
import { assertPossible } from './possible'
import { plainTheme } from './theme'
import {
  attrsOf,
  childrenOf,
  make,
  nameOf,
  parse,
  root,
  setAttribute,
  visit,
  write,
  type XNode,
} from './xml'

export { CannotAppend } from '../../append/refusal'
export { First, Second } from './files'

const WHERE_GENOFFICE_LOOKS = { header: 'word/header1.xml', footer: 'word/footer1.xml' }
const DRAWN = /(?:chart|chartshapes|chartex|chartstyle|chartcolorstyle|diagram\w+)\+xml$/

export type AppendedDocument = {
  bytes: Uint8Array
  parts: ReadonlyMap<string, string>
  styles: ReadonlyMap<string, string>
  styleNames: ReadonlyMap<string, string>
  bookmarks: ReadonlyMap<string, string>
  listNumber: (was: number) => number
  more: { note: number; comment: number }
}

export async function appendDocument(first: First, second: Second): Promise<AppendedDocument> {
  assertPossible(first, second)
  const body = childrenOf(second.body)
  if (!body.some((node) => /^w:(?:p|tbl|sdt)$/.test(nameOf(node) ?? ''))) body.unshift(make('w:p'))

  const copy = new PartsCopy(second.archive, first.archive, WHERE_GENOFFICE_LOOKS)
  joinFonts(first, second, copy)
  const stories = second.stories.map((story) => second.tree(story))
  const given = second.treeOf('styles')
  if (given) sayDefaults(root(given))
  const plain = plainTheme(first, second)
  if (plain)
    for (const tree of [
      ...stories,
      ...['styles', 'numbering'].flatMap((type) => [second.treeOf(type) ?? []]),
    ])
      plain(tree)
  const styles = joinStyles(first, second)
  const lists = joinLists(first, second, styles.ids, [...stories, styles.added])
  const notes = joinNotes(first, second)
  const marks = joinMarks(first, second)
  settleFields(first, second, marks, styles.names)
  joinSections(first, second)
  joinDivisions(first, second)

  const drawings = new Map<string, ReadonlyMap<string, string>>()
  const linked = (type: string, into: string, nodes: XNode[]) => {
    const from = type ? second.part(type) : second.main
    if (from !== undefined) joinLinks(first, second, copy, { from, into, nodes, drawings })
  }
  const add = (type: string, element: string, nodes: XNode[], before?: RegExp) => {
    if (!nodes.length) return
    const part = first.ensure(type, second, element)
    linked(type, part, nodes)
    splice(first, part, element, nodes, second.textOf(type), before)
  }
  add('styles', 'w:styles', styles.added)
  if (lists) {
    add('numbering', 'w:numbering', lists.bullets, /<w:(?:abstractNum|num|numIdMacAtCleanup)[\s/>]/)
    add('numbering', 'w:numbering', lists.definitions, /<w:(?:num|numIdMacAtCleanup)[\s/>]/)
    add('numbering', 'w:numbering', lists.lists, /<w:numIdMacAtCleanup[\s/>]/)
  }
  for (const { type, root, nodes } of notes.added) add(type, root, nodes)
  linked('', first.main, body)
  splice(first, first.main, 'w:body', body, second.text(second.main))

  copy.write((xml, part) => {
    const drawn = plain && DRAWN.test(copy.typeOf(part)) && !hasOwnTheme(second, part)
    const tree = drawn ? parse(xml) : undefined
    if (tree) plain!(tree)
    const now = tree ? write(tree) : second.written(part, xml)
    const ids = drawings.get(part)
    if (!ids) return now
    return now.replace(/(\srelId=")([^"]+)"/g, (whole, start: string, id: string) =>
      ids.has(id) ? `${start}${ids.get(id)}"` : whole,
    )
  })
  return {
    bytes: await zipped(first),
    parts: copy.to,
    styles: styles.ids,
    styleNames: styles.names,
    bookmarks: marks.bookmarks,
    listNumber: lists?.number ?? ((was) => was),
    more: notes.more,
  }
}

const hasOwnTheme = ({ archive }: Second, part: string) =>
  linkedFrom(archive, part, 'themeOverride') !== undefined

type LinksOf = {
  from: string
  into: string
  nodes: XNode[]
  /** The ids that the data of a diagram uses for its drawing, which are of the text around it. */
  drawings: Map<string, ReadonlyMap<string, string>>
}

function joinLinks(
  first: First,
  second: Second,
  copy: PartsCopy,
  { from, into, nodes, drawings }: LinksOf,
): void {
  const links = second.archive.readRels(from)
  const uses: [XNode, string][] = []
  const used = new Set<string>()
  const diagrams = new Set<string>()
  visit(nodes, (node) => {
    for (const [name, value] of Object.entries(attrsOf(node))) {
      if (!name.startsWith('r:') && name !== 'o:relid') continue
      if (value.startsWith(OF_FIRST)) setAttribute(node, name, value.slice(OF_FIRST.length))
      const link = links.get(value)
      if (!link) continue
      uses.push([node, name])
      used.add(value)
      if (name === 'r:dm') diagrams.add(partOf(from, link) ?? '')
    }
  })
  const drawingIn = (data: string) =>
    [...(second.archive.readText(data) ?? '').matchAll(/\srelId="([^"]+)"/g)].map(([, id]) => id!)
  for (const id of [...diagrams].flatMap(drawingIn)) if (links.has(id)) used.add(id)

  const ids = [...used]
  const now = first.link(
    into,
    ids.map((id): Link => {
      const { type, target, targetMode } = links.get(id)!
      const part = partOf(from, { target, targetMode })
      if (part && second.archive.has(part)) {
        copy.take(part)
        return { type, target: relative(into, copy.to.get(part)!) }
      }
      return { type, target, external: targetMode === 'External' }
    }),
  )
  const renamed = new Map(ids.map((id, at) => [id, now[at]!]))
  for (const [node, name] of uses) setAttribute(node, name, renamed.get(attrsOf(node)[name]!))
  for (const data of diagrams) drawings.set(data, renamed)
}

function splice(
  first: First,
  part: string,
  element: string,
  nodes: readonly XNode[],
  theirs: string,
  before?: RegExp,
): void {
  first.change(part, (xml) => {
    const outer = element === 'w:body' ? 'w:document' : element
    const [ours, donors] = [namespacesOf(xml, outer), namespacesOf(theirs, outer)]
    const conflicts = [...donors].filter(([prefix, uri]) => (ours.get(prefix) ?? uri) !== uri)
    for (const node of nodes)
      for (const [prefix, uri] of conflicts) setAttribute(node, `xmlns:${prefix}`, uri)
    const added = write(nodes)
    const at = before ? xml.search(before) : -1
    let whole = at < 0 ? withLast(xml, element, added) : xml.slice(0, at) + added + xml.slice(at)
    const [, ignored = ''] =
      /\smc:Ignorable\s*=\s*["']([^"']*)["']/.exec(openTag(theirs, outer)) ?? []
    for (const prefix of ignored.split(/\s+/).filter(Boolean))
      if (!conflicts.some(([each]) => each === prefix)) whole = ignorePrefix(whole, prefix)
    return bindUnboundPrefixes(whole, Object.fromEntries(donors))
  })
}

const zipped = ({ archive }: First): Promise<Uint8Array> => packed(archive)
