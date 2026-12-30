import type { First, Second } from './files'
import { freeCode } from './lists'
import { all, attrsOf, childrenOf, nameOf, root, setAttribute, visit, type XNode } from './xml'

export const NOTES = [
  ['footnotes', 'w:footnote', 'w:footnoteReference'],
  ['endnotes', 'w:endnote', 'w:endnoteReference'],
] as const
const SEPARATOR = /^(?:separator|continuationSeparator|continuationNotice)$/
const OF_COMMENT = ['w:comment', 'w:commentReference', 'w:commentRangeStart', 'w:commentRangeEnd']
const ABOUT_COMMENTS = ['commentsExtended', 'commentsIds', 'commentsExtensible'] as const
const PARAGRAPH_CODES = ['w14:paraId', 'w15:paraId', 'w15:paraIdParent', 'w16cid:paraId']
const COMMENT_CODES = ['w16cid:durableId', 'w16cex:durableId']

const numbersIn = (xml: string, elements: string) =>
  [...xml.matchAll(new RegExp(`<(?:${elements})\\b[^>]*?\\sw:id="(-?\\d{1,9})"`, 'g'))].map(
    ([, id]) => Number(id),
  )
const after = (numbers: readonly number[]) => Math.max(-1, ...numbers) + 1

function renumber(nodes: readonly XNode[], more: number): void {
  for (const node of nodes) {
    const id = Number(attrsOf(node)['w:id'])
    if (Number.isInteger(id)) setAttribute(node, 'w:id', `${id + more}`)
  }
}

type JoinedNotes = {
  more: { note: number; comment: number }
  added: { type: string; root: string; nodes: XNode[] }[]
}

export function joinNotes(first: First, second: Second): JoinedNotes {
  const texts = second.stories.map((story) => second.tree(story))
  const more = {
    note: after(NOTES.flatMap(([type, element]) => numbersIn(first.textOf(type), element))),
    comment: after(numbersIn(first.textOf('comments'), 'w:comment')),
  }
  const added: JoinedNotes['added'] = []
  for (const [type, element, reference] of NOTES) {
    renumber(
      texts.flatMap((text) => all(text, reference)),
      more.note,
    )
    const tree = second.treeOf(type)
    if (!tree) continue
    const isNew = first.part(type) === undefined
    const notes = childrenOf(root(tree)).filter((node) => nameOf(node) === element)
    const own = notes.filter((note) => !SEPARATOR.test(attrsOf(note)['w:type'] ?? ''))
    if (!own.length) continue
    renumber(own, more.note)
    added.push({ type, root: `w:${type}`, nodes: isNew ? notes : own })
  }

  const comments = second.treeOf('comments')
  newCodes(first, second, texts)
  const own = comments
    ? childrenOf(root(comments)).filter((node) => nameOf(node) === 'w:comment')
    : []
  renumber(
    texts.flatMap((text) => all(text, ...OF_COMMENT)),
    more.comment,
  )
  if (own.length) {
    added.push({ type: 'comments', root: 'w:comments', nodes: own })
    for (const type of ABOUT_COMMENTS) addAll(second, type, added)
    addAll(second, 'people', added, authorsIn(first))
  }
  return { more, added }
}

const authorsIn = (first: First) =>
  new Set(
    [...first.textOf('people').matchAll(/<w15:person\b[^>]*\sw15:author="([^"]*)"/g)].map(
      ([, name]) => name,
    ),
  )

function addAll(
  second: Second,
  type: string,
  added: JoinedNotes['added'],
  known: ReadonlySet<string | undefined> = new Set(),
): void {
  const tree = second.treeOf(type)
  if (!tree) return
  const list = root(tree)
  const nodes = childrenOf(list).filter(
    (node) => !('#text' in node) && !known.has(attrsOf(node)['w15:author']),
  )
  if (nodes.length) added.push({ type, root: nameOf(list)!, nodes })
}

/** A paragraph and a comment have a code of their own, which the parts about comments name. */
function newCodes(first: First, second: Second, texts: readonly XNode[][]): void {
  const about = ABOUT_COMMENTS.flatMap((type) => second.treeOf(type) ?? [])
  const ours = [
    ...first.stories.map(first.text),
    ...ABOUT_COMMENTS.map((type) => first.textOf(type)),
  ]
  for (const codes of [PARAGRAPH_CODES, COMMENT_CODES]) {
    const pattern = new RegExp(`\\s(?:${codes.join('|')})="([^"]+)"`, 'g')
    const taken = new Set(
      ours.flatMap((xml) => [...xml.matchAll(pattern)].map(([, id]) => id!.toUpperCase())),
    )
    const now = new Map<string, string>()
    for (const tree of [...texts, about])
      visit(tree, (node) => {
        const attributes = attrsOf(node)
        for (const name of codes) {
          const was = attributes[name]?.toUpperCase()
          if (was === undefined) continue
          if (!now.has(was)) now.set(was, freeCode(was, taken))
          if (now.get(was) !== was) setAttribute(node, name, now.get(was))
        }
      })
  }
}
