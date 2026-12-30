import { XMLParser } from 'fast-xml-parser'
import {
  attrsOf,
  childrenOf,
  nameOf,
  type XNode,
} from '../../../../packages/docx-engine/src/xml-utils'

export {
  attrsOf,
  childrenOf,
  nameOf,
  textOf,
  type XNode,
} from '../../../../packages/docx-engine/src/xml-utils'

const COMMENT = '#comment'
const CDATA = '#cdata'
const parser = new XMLParser({
  preserveOrder: true,
  ignoreAttributes: false,
  attributeNamePrefix: '',
  trimValues: false,
  parseTagValue: false,
  parseAttributeValue: false,
  processEntities: false,
  commentPropName: COMMENT,
  cdataPropName: CDATA,
  maxNestedTags: 100_000,
})

export function parse(xml: string): XNode[] {
  const nodes = parser.parse(xml) as XNode[]
  const waiting = [nodes]
  for (let among = waiting.pop(); among; among = waiting.pop()) {
    const inside = among.filter((node) => nameOf(node) !== undefined && !isText(node))
    if (inside.some((node) => !nameOf(node)!.startsWith('#')))
      among.splice(0, Infinity, ...among.filter((node) => !isText(node) || !isBlank(node)))
    waiting.push(...inside.map(childrenOf))
  }
  return nodes
}

const quoted = (value: string) => (value.includes('"') ? `'${value}'` : `"${value}"`)
const isText = (node: XNode) => '#text' in node
const isBlank = (node: XNode) => !`${node['#text'] as string}`.trim()

export function write(nodes: readonly XNode[]): string {
  const out: string[] = []
  const waiting: (XNode | string)[] = nodes.toReversed()
  for (let next = waiting.pop(); next !== undefined; next = waiting.pop()) {
    if (typeof next === 'string') {
      out.push(next)
      continue
    }
    if (isText(next)) {
      out.push(`${next['#text'] as string}`)
      continue
    }
    const name = nameOf(next)!
    const inside = childrenOf(next)
    const attributes = Object.entries(attrsOf(next))
      .map(([key, value]) => ` ${key}=${quoted(value)}`)
      .join('')
    if (name === COMMENT || name === CDATA) {
      const text = inside.map((each) => each['#text'] as string).join('')
      out.push(name === COMMENT ? `<!--${text}-->` : `<![CDATA[${text}]]>`)
    } else if (name.startsWith('?')) out.push(`<${name}${attributes}?>`)
    else if (!inside.length) out.push(`<${name}${attributes}/>`)
    else {
      out.push(`<${name}${attributes}>`)
      waiting.push(`</${name}>`, ...inside.toReversed())
    }
  }
  return out.join('')
}

export function visit(
  nodes: XNode[],
  see: (node: XNode, name: string, among: XNode[]) => unknown,
): void {
  const waiting: [XNode, XNode[]][] = nodes.toReversed().map((node) => [node, nodes])
  for (let next = waiting.pop(); next; next = waiting.pop()) {
    const [node, among] = next
    const name = nameOf(node)
    if (name === undefined || name.startsWith('#')) continue
    if (see(node, name, among) === false) continue
    const inside = childrenOf(node)
    for (let at = inside.length - 1; at >= 0; at--) waiting.push([inside[at]!, inside])
  }
}

export function all(nodes: XNode[], ...names: string[]): XNode[] {
  const found: XNode[] = []
  visit(nodes, (node, name) => {
    if (names.includes(name)) found.push(node)
  })
  return found
}

export const child = (node: XNode | undefined, name: string) =>
  node && childrenOf(node).find((each) => nameOf(each) === name)
export const root = (nodes: readonly XNode[]) =>
  nodes.find((node) => /^[^#?]/.test(nameOf(node) ?? '#'))!
export const make = (
  name: string,
  attributes: Record<string, string> = {},
  inside: XNode[] = [],
): XNode => ({ [name]: inside, ':@': { ...attributes } })
export function setAttribute(node: XNode, name: string, value: string | undefined): void {
  const attributes = ((node[':@'] as Record<string, string> | undefined) ??= {})
  if (value === undefined) delete attributes[name]
  else attributes[name] = value
}

export const highest = (xml: string, element: string, attribute: string) =>
  Math.max(
    0,
    ...[...xml.matchAll(new RegExp(`<${element}\\b[^>]*?\\s${attribute}="(\\d{1,9})"`, 'g'))].map(
      ([, number]) => Number(number),
    ),
  )

export function remove(among: XNode[], node: XNode): void {
  const at = among.indexOf(node)
  if (at >= 0) among.splice(at, 1)
}

export function putInOrder(parent: XNode, node: XNode, order: readonly string[]): XNode {
  const inside = childrenOf(parent)
  const rank = (each: XNode) => order.indexOf(nameOf(each) ?? '')
  const own = rank(node)
  const at = inside.findIndex((each) => rank(each) > own)
  inside.splice(at < 0 ? inside.length : at, 0, node)
  return node
}

export const childOr = (parent: XNode, name: string, order: readonly string[]): XNode =>
  child(parent, name) ?? putInOrder(parent, make(name), order)

export const FILL = /^a:(?:noFill|solidFill|gradFill|blipFill|pattFill|grpFill)$/
