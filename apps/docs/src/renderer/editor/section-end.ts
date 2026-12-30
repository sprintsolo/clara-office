import { Extension } from '@tiptap/core'
import { Plugin, type EditorState, type Transaction } from '@tiptap/pm/state'
import { ReplaceStep } from '@tiptap/pm/transform'
import { isHistoryTransaction } from '@tiptap/pm/history'
import type { Node as PmNode } from '@tiptap/pm/model'
import { activeTracking, TRACK_IGNORE } from './revisions'
import type { PmNode as JsonNode } from './convert'

/**
 * Modified by clara-office: a new file.
 *
 * Word keeps the setup of a section in the mark of its last paragraph. When that paragraph is
 * joined to the one before it, its mark is the one that stays, so the section still ends there.
 * ProseMirror keeps the attributes of the first paragraph. The end of a section is found by
 * `docxIndex`, which the joined paragraph takes from the second one here.
 */
type Attrs = PmNode['attrs']
type Part = { pos: number; end: Attrs; isFirst?: boolean }

function partsOfParagraphs(
  transactions: readonly Transaction[],
  isTracking: boolean,
): readonly Part[] {
  let found: Part[] = []
  for (const tr of transactions) {
    const isJoinReverted = isTracking && !tr.getMeta(TRACK_IGNORE)
    const isHistory = isHistoryTransaction(tr)
    tr.steps.forEach((step, at) => {
      const before = found
      const map = tr.mapping.maps[at]!
      found = before.map((part) => ({ ...part, pos: map.map(part.pos) }))
      if (!(step instanceof ReplaceStep)) return
      const { content, openEnd } = step.slice
      if (content.firstChild?.isBlock && !openEnd) return
      const [$from, $to] = [tr.docs[at]!.resolve(step.from), tr.docs[at]!.resolve(step.to)]
      if ($from.depth !== 1 || $to.depth !== 1) return
      const shown = isHistory
        ? tr.before.nodeAt(
            tr.mapping.maps
              .slice(0, at)
              .reduceRight((pos, earlier) => earlier.invert().map(pos, -1), $to.before()),
          )
        : null
      const end = before.find(({ pos }) => pos === $to.before())?.end ?? (shown ?? $to.parent).attrs
      const after = tr.docs[at + 1] ?? tr.doc
      const [$first, $last] = [
        after.resolve(map.map(step.from, -1)),
        after.resolve(map.map(step.to)),
      ]
      if (end.docxIndex == null || !hasPlacedParts(end) || $last.depth !== 1) return
      const parts: Part[] = [{ pos: $last.before(), end }]
      if ($from.index(0) === $to.index(0)) {
        if (isHistory || $first.sameParent($last)) return
        parts.push({ pos: $first.before(), end, isFirst: true })
      } else if (isJoinReverted || !end.endsSection) return
      found = [...found.filter((each) => parts.every(({ pos }) => pos !== each.pos)), ...parts]
    })
  }
  return found
}

/** whether the file has something at the paragraph that only one of its parts may have */
const hasPlacedParts = (attrs: Attrs) =>
  attrs.endsSection ||
  attrs.sdtShell ||
  ['bookmarks', 'hiddenBookmarks', 'commentStarts', 'commentEnds'].some((key) => attrs[key]?.length)

const isInGroup = (shell: unknown) =>
  typeof shell === 'string' && JSON.parse(shell).group !== undefined

export function keepSectionEnds(
  transactions: readonly Transaction[],
  state: EditorState,
): Transaction | null {
  const { tr } = state
  for (const { pos, end, isFirst } of partsOfParagraphs(transactions, !!activeTracking(state))) {
    const node = tr.doc.nodeAt(pos)
    if (!node?.isTextblock || node.attrs.docxIndex === end.docxIndex) continue
    if (node.attrs.docxIndex != null && !end.endsSection) continue
    const { docxIndex, docxEpoch, endsSection, sectPrChange } = end
    const own = isInGroup(node.attrs.sdtShell) ? null : node.attrs.sdtShell
    const sdtShell = end.sdtShell ?? own
    tr.setNodeMarkup(pos, undefined, {
      ...node.attrs,
      ...{ docxIndex, docxEpoch, endsSection, sectPrChange, sdtShell },
      ...(isFirst && { isPutBefore: true }),
    })
  }
  return tr.docChanged ? tr.setMeta(TRACK_IGNORE, true) : null
}

/**
 * A save reads the file back, where an empty paragraph that ends a section is a protected block.
 * `next` (the file as read) with the paragraph that `prev` (the editor) has, for more text.
 */
export function keepEmptySectionEnds(prev: JsonNode, next: JsonNode): JsonNode {
  const [before, after] = [prev.content ?? [], next.content ?? []]
  if (before.length !== after.length) return next
  const content = after.map((read, at) => {
    const node = before[at]!
    const isEmptyEnd = node.attrs?.endsSection && !node.content?.length
    if (!isEmptyEnd || read.type !== 'docProtected') return read
    const { docxIndex, docxEpoch } = read.attrs ?? {}
    return { ...node, attrs: { ...node.attrs, docxIndex, docxEpoch, isPutBefore: false } }
  })
  return { ...next, content }
}

export const SectionEndExtension = Extension.create({
  name: 'sectionEnd',
  addProseMirrorPlugins: () => [
    new Plugin({ appendTransaction: (trs, _before, state) => keepSectionEnds(trs, state) }),
  ],
})
