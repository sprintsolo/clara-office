import {
  attrsOf,
  child,
  childrenOf,
  make,
  nameOf,
  parse,
  root,
  setAttribute,
  write,
  type XNode,
} from '../../append/xml'

const LISTS = ['metadataTypes', 'metadataStrings', 'mdxMetadata', 'futureMetadata', 'cellMetadata']

export function joinMetadata(ours: string, theirs: string): { xml: string; cell: number } {
  const [ourTree, tree] = [parse(ours), parse(theirs)]
  const [own, second] = [root(ourTree), root(tree)]
  const listOf = (name: string, attributes: Record<string, string> = {}): XNode => {
    const found = childrenOf(own).find(
      (list) =>
        nameOf(list) === name && (!attributes.name || attrsOf(list).name === attributes.name),
    )
    if (found) return found
    const rank = LISTS.indexOf(name)
    const after = childrenOf(own).findLastIndex((list) => {
      const other = LISTS.indexOf(nameOf(list) ?? '')
      return other >= 0 && other <= rank
    })
    const list = make(name, attributes)
    childrenOf(own).splice(after + 1, 0, list)
    return list
  }
  const append = (list: XNode, entries: readonly XNode[]): number => {
    const start = childrenOf(list).length
    childrenOf(list).push(...entries)
    setAttribute(list, 'count', `${childrenOf(list).length}`)
    return start
  }
  for (const [name, value] of Object.entries(attrsOf(second)))
    if (name.startsWith('xmlns:') && attrsOf(own)[name] === undefined)
      setAttribute(own, name, value)
  const typesOf = childrenOf(child(second, 'metadataTypes') ?? {})
  const types = listOf('metadataTypes')
  const typeNow = typesOf.map((type) => {
    const known = childrenOf(types).findIndex((each) => attrsOf(each).name === attrsOf(type).name)
    return (known < 0 ? append(types, [type]) : known) + 1
  })
  const future = new Map(
    childrenOf(second)
      .filter((list) => nameOf(list) === 'futureMetadata')
      .map((list) => {
        const { name = '' } = attrsOf(list)
        return [name, append(listOf('futureMetadata', { name }), childrenOf(list))] as const
      }),
  )
  const cells = childrenOf(child(second, 'cellMetadata') ?? {})
  for (const record of cells.flatMap(childrenOf)) {
    const { t = '1', v = '0' } = attrsOf(record)
    const { name = '' } = attrsOf(typesOf[Number(t) - 1] ?? {})
    setAttribute(record, 't', `${typeNow[Number(t) - 1] ?? t}`)
    setAttribute(record, 'v', `${Number(v) + (future.get(name) ?? 0)}`)
  }
  const cell = cells.length ? append(listOf('cellMetadata'), cells) : 0
  return { xml: write(ourTree), cell }
}
