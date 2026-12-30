import type { First, Second } from './files'
import {
  all,
  attrsOf,
  child,
  childrenOf,
  highest,
  nameOf,
  root,
  setAttribute,
  valueOf,
  type XNode,
} from './xml'

const plus = (node: XNode, attribute: string, more: number) => {
  const number = Number(attrsOf(node)[attribute])
  if (Number.isInteger(number)) setAttribute(node, attribute, `${number + more}`)
}

type JoinedLists = {
  number: (was: number) => number
  bullets: XNode[]
  definitions: XNode[]
  lists: XNode[]
}

export function joinLists(
  first: First,
  second: Second,
  styles: ReadonlyMap<string, string>,
  texts: readonly XNode[][],
): JoinedLists | undefined {
  const tree = second.treeOf('numbering')
  if (!tree) return
  const ours = first.textOf('numbering')
  const more = {
    bullet: highest(ours, 'w:numPicBullet', 'w:numPicBulletId') + 1,
    definition: highest(ours, 'w:abstractNum', 'w:abstractNumId') + 1,
    list: highest(ours, 'w:num', 'w:numId'),
  }
  const added = childrenOf(root(tree))
  const named = (name: string) => added.filter((node) => nameOf(node) === name)
  const [bullets, definitions, lists] = [
    named('w:numPicBullet'),
    named('w:abstractNum'),
    named('w:num'),
  ]
  for (const bullet of bullets) plus(bullet, 'w:numPicBulletId', more.bullet)
  for (const each of all([...definitions, ...lists], 'w:lvlPicBulletId'))
    plus(each, 'w:val', more.bullet)
  const taken = new Set(
    [...ours.matchAll(/<w:nsid\b[^>]*\sw:val="([^"]+)"/g)].map(([, id]) => id!.toUpperCase()),
  )
  for (const definition of definitions) {
    plus(definition, 'w:abstractNumId', more.definition)
    const id = child(definition, 'w:nsid')
    if (id) setAttribute(id, 'w:val', freeCode(valueOf(id) ?? '', taken))
  }
  for (const list of lists) {
    plus(list, 'w:numId', more.list)
    plus(child(list, 'w:abstractNumId')!, 'w:val', more.definition)
    setAttribute(list, 'w16cid:durableId', undefined)
  }
  for (const link of all([...definitions, ...lists], 'w:pStyle', 'w:styleLink', 'w:numStyleLink')) {
    const now = styles.get(valueOf(link) ?? '')
    if (now !== undefined) setAttribute(link, 'w:val', now)
  }
  for (const text of texts)
    for (const properties of all(text, 'w:numPr')) {
      const list = child(properties, 'w:numId')
      if (list && valueOf(list) !== '0') plus(list, 'w:val', more.list)
    }
  return { number: (was) => (was === 0 ? 0 : was + more.list), bullets, definitions, lists }
}

/** Word joins two lists that have the same code. */
export function freeCode(wanted: string, taken: Set<string>): string {
  let code = wanted.toUpperCase()
  for (let next = 1; !code || taken.has(code); next++)
    code = next.toString(16).toUpperCase().padStart(8, '0')
  taken.add(code)
  return code
}
