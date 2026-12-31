import type { Block } from '@genoffice/docx-engine'
import { Extension } from '@tiptap/core'
import { Plugin, type EditorState, type Transaction } from '@tiptap/pm/state'
import { ReplaceStep } from '@tiptap/pm/transform'
import { isHistoryTransaction } from '@tiptap/pm/history'
import type { Node as PmNode } from '@tiptap/pm/model'
import { activeTracking, TRACK_IGNORE } from './revisions'
import type { PmNode as JsonNode } from './convert'
import { anchorOf, sdtShellOf, shellAround } from './control-ends'

/**
 * Modified by clara-office: a new file.
 *
 * Word keeps the setup of a section in the mark of its last paragraph. When that paragraph is
 * joined to the one before it, its mark is the one that stays, so the section still ends there.
 * ProseMirror keeps the attributes of the first paragraph. The end of a section is found by
 * `docxIndex`, which the joined paragraph takes from the second one here.
 */
type Attrs = PmNode['attrs']
/**
 * `joinedTo`: the paragraph in front of one that undo takes out of it.
 * `isLeft`: only the line that Enter made behind the paragraph was deleted.
 */
type Part = { pos: number; end: Attrs; isFirst?: boolean; joinedTo?: number; isLeft?: boolean }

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
      const isGone = ({ pos }: Part) =>
        step instanceof ReplaceStep && map.mapResult(pos).deletedAfter
      found = before
        .filter((part) => !isGone(part))
        .map(({ joinedTo, ...part }) => ({
          ...part,
          pos: map.map(part.pos),
          joinedTo: joinedTo === undefined ? undefined : map.map(joinedTo),
        }))
      if (!(step instanceof ReplaceStep)) return
      if (!isHistory) found.push(...partsBeforeLines(tr.docs[at]!, step))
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
      if (!hasPlacedParts(end) || $last.depth !== 1) return
      const parts: Part[] = [{ pos: $last.before(), end }]
      if ($from.index(0) === $to.index(0)) {
        if ($first.sameParent($last)) return
        if (isHistory && end.docxIndex == null) return
        if (isHistory) parts[0]!.joinedTo = $first.before()
        else parts.push({ pos: $first.before(), end, isFirst: true })
      } else if (isJoinReverted || !end.endsSection || end.docxIndex == null) return
      found = [...found.filter((each) => parts.every(({ pos }) => pos !== each.pos)), ...parts]
    })
  }
  return found
}

function partsBeforeLines(doc: PmNode, { from, to }: ReplaceStep): Part[] {
  const found: Part[] = []
  doc.nodesBetween(from, to, (line, pos) => {
    const previous = doc.resolve(pos).nodeBefore
    const start = pos - (previous?.nodeSize ?? 0)
    const isDeleted = from <= pos && pos + line.nodeSize <= to && start < from
    if (isDeleted && line.attrs.endsForPrevious && previous && !previous.attrs.endsSection)
      found.push({ pos: start, end: line.attrs, isLeft: true })
    return false
  })
  return found
}

/** whether the file has something at the paragraph that only one of its parts may have */
const hasPlacedParts = (attrs: Attrs) =>
  attrs.endsSection ||
  attrs.sdtShell ||
  ['bookmarks', 'hiddenBookmarks', 'commentStarts', 'commentEnds'].some((key) => attrs[key]?.length)

/** the start and the end of a control with several paragraphs stay with the place in the file */
function shellInPlace(attrs: Attrs): string | null {
  const shell = sdtShellOf({ attrs })
  return shell?.group === undefined
    ? attrs.sdtShell
    : JSON.stringify({ ...shell, tookPlaceOf: anchorOf({ attrs }) })
}

/** A paragraph that undo brought back after a save has its control, and no place in the file */
function shellOfPart(attrs: Attrs, isFirst: boolean): string | null {
  const shell = sdtShellOf({ attrs })
  if (!shell || shell.tookPlaceOf) return null
  return JSON.stringify({ ...shell, [isFirst ? 'closeXml' : 'openXml']: '' })
}

export function keepSectionEnds(
  transactions: readonly Transaction[],
  state: EditorState,
): Transaction | null {
  const { tr } = state
  const give = (pos: number, end: Attrs, isPutBefore?: boolean) => {
    const { attrs, content } = tr.doc.nodeAt(pos)!
    const { docxIndex, docxEpoch, endsSection, sectPrChange } = end
    tr.setNodeMarkup(pos, undefined, {
      ...attrs,
      ...{
        docxIndex,
        docxEpoch,
        endsSection,
        sectPrChange,
        sdtShell: end.sdtShell ?? shellInPlace(attrs),
        endsForPrevious: !!end.endsForPrevious && !content.size,
      },
      ...(isPutBefore && { isPutBefore }),
    })
  }
  const parts = partsOfParagraphs(transactions, !!activeTracking(state))
  const isMoved = ({ docxIndex }: Attrs) =>
    tr.doc.children.some(({ attrs }) => attrs.endsSection && attrs.docxIndex === docxIndex)
  for (const { pos, end, isFirst, joinedTo, isLeft } of parts) {
    const node = tr.doc.nodeAt(pos)
    if (!node?.isTextblock || (isLeft && isMoved(end))) continue
    if (joinedTo !== undefined) {
      if (tr.doc.nodeAt(joinedTo)?.attrs.docxIndex != null) continue
      if (!end.sdtShell || node.attrs.sdtShell || !node.attrs.endsSection) continue
      give(joinedTo, end)
      give(pos, { ...end, sdtShell: null })
      continue
    }
    if (end.docxIndex == null) {
      const sdtShell = shellOfPart(end, !!isFirst)
      if (sdtShell) tr.setNodeMarkup(pos, undefined, { ...node.attrs, sdtShell })
      continue
    }
    if (node.attrs.docxIndex === end.docxIndex) continue
    if (node.attrs.docxIndex != null && !end.endsSection) continue
    give(pos, end, isFirst)
  }
  return tr.docChanged ? tr.setMeta(TRACK_IGNORE, true) : null
}

/**
 * A save reads the file back, where an empty paragraph that ends a section is a protected block.
 * `next` (the file as read) with the paragraph that `prev` (the editor) has, for more text.
 */
export function keepEmptySectionEnds(
  prev: JsonNode,
  next: JsonNode,
  blocks: readonly Block[],
): JsonNode {
  const [before, after] = [prev.content ?? [], next.content ?? []]
  if (before.length !== after.length) return next
  const content = after.map((read, at) => {
    const node = before[at]!
    const isEmptyEnd = node.attrs?.endsSection && !node.content?.length
    if (!isEmptyEnd || read.type !== 'docProtected') return read
    const { docxIndex, docxEpoch } = read.attrs ?? {}
    const block = blocks.find((each) => each.docxIndex === docxIndex)
    const shell = block && shellAround(block)
    const sdtShell = shell ? JSON.stringify(shell) : null
    const place = node.attrs!.docxIndex
    const isPart = place != null && before[at - 1]?.attrs?.docxIndex === place
    const endsForPrevious = isPart || !!node.attrs!.endsForPrevious
    return {
      ...node,
      attrs: {
        ...node.attrs,
        ...{ docxIndex, docxEpoch, sdtShell, endsForPrevious, isPutBefore: false },
      },
    }
  })
  return { ...next, content }
}

export const SectionEndExtension = Extension.create({
  name: 'sectionEnd',
  addProseMirrorPlugins: () => [
    new Plugin({ appendTransaction: (trs, _before, state) => keepSectionEnds(trs, state) }),
  ],
})
