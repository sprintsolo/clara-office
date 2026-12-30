import { Extension } from '@tiptap/core'
import { Plugin, type EditorState, type Transaction } from '@tiptap/pm/state'
import { ReplaceStep } from '@tiptap/pm/transform'
import type { Node as PmNode } from '@tiptap/pm/model'
import { activeTracking, TRACK_IGNORE } from './revisions'

/**
 * Modified by clara-office: a new file.
 *
 * Word keeps the setup of a section in the mark of its last paragraph. When that paragraph is
 * joined to the one before it, its mark is the one that stays, so the section still ends there.
 * ProseMirror keeps the attributes of the first paragraph. The end of a section is found by
 * `docxIndex`, which the joined paragraph takes from the second one here.
 */
type Attrs = PmNode['attrs']
type Joined = { pos: number; end: Attrs }

function joinedSectionEnds(
  transactions: readonly Transaction[],
  isTracking: boolean,
): readonly Joined[] {
  let found: Joined[] = []
  for (const tr of transactions) {
    const isReverted = isTracking && !tr.getMeta(TRACK_IGNORE)
    tr.steps.forEach((step, at) => {
      const before = found
      const map = tr.mapping.maps[at]!
      found = before.map(({ pos, end }) => ({ pos: map.map(pos), end }))
      if (isReverted || !(step instanceof ReplaceStep)) return
      const { content, openEnd } = step.slice
      if (content.firstChild?.isBlock && !openEnd) return
      const [$from, $to] = [tr.docs[at]!.resolve(step.from), tr.docs[at]!.resolve(step.to)]
      if ($from.depth !== 1 || $to.depth !== 1 || $from.index(0) === $to.index(0)) return
      const end = before.find(({ pos }) => pos === $to.before())?.end ?? $to.parent.attrs
      const $joined = (tr.docs[at + 1] ?? tr.doc).resolve(map.map(step.to))
      if (!end.endsSection || end.docxIndex == null || $joined.depth !== 1) return
      const pos = $joined.before()
      found = [...found.filter((each) => each.pos !== pos), { pos, end }]
    })
  }
  return found
}

const isInGroup = (shell: unknown) =>
  typeof shell === 'string' && JSON.parse(shell).group !== undefined

export function keepSectionEnds(
  transactions: readonly Transaction[],
  state: EditorState,
): Transaction | null {
  const { tr } = state
  for (const { pos, end } of joinedSectionEnds(transactions, !!activeTracking(state))) {
    const node = tr.doc.nodeAt(pos)
    if (!node?.isTextblock || node.attrs.docxIndex === end.docxIndex) continue
    const { docxIndex, docxEpoch, endsSection, sectPrChange } = end
    const own = isInGroup(node.attrs.sdtShell) ? null : node.attrs.sdtShell
    const sdtShell = end.sdtShell ?? own
    tr.setNodeMarkup(pos, undefined, {
      ...node.attrs,
      ...{ docxIndex, docxEpoch, endsSection, sectPrChange, sdtShell },
    })
  }
  return tr.docChanged ? tr.setMeta(TRACK_IGNORE, true) : null
}

export const SectionEndExtension = Extension.create({
  name: 'sectionEnd',
  addProseMirrorPlugins: () => [
    new Plugin({ appendTransaction: (trs, _before, state) => keepSectionEnds(trs, state) }),
  ],
})
