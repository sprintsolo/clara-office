import { rawPPrOf, type Block, type GeneratedBlock, type SaveBlock } from '@genoffice/docx-engine'
import type { SdtShell } from '@genoffice/docx-engine'
import { enterInControl } from './one-paragraph-control'

type GroupEmit = { at: number; idx: number; open: boolean; close: boolean }
type Side = 'openXml' | 'closeXml'

// Modified by clara-office: a new file, a split paragraph lost the end of its section and its content control
export function paragraphParts({
  saveBlocks,
  originalByIndex,
  positionOfIndex,
  groupEmits,
}: {
  saveBlocks: SaveBlock[]
  originalByIndex: ReadonlyMap<number, Block>
  positionOfIndex: ReadonlyMap<number, number>
  groupEmits: ReadonlyMap<number, GroupEmit[]>
}) {
  const indexAt: Array<number | null> = []
  const controlAt: Array<string | undefined> = []
  const partsAt = new Map<number, number[]>()
  const closeMovedTo = new Map<number, number>()
  let returned: number[] = []
  const alone: number[][] = []

  const originalAt = (at: number) => originalByIndex.get(indexAt[at] ?? -1)
  const generatedAt = (at: number): GeneratedBlock | undefined => {
    const saved = saveBlocks[at]
    return saved?.kind === 'generated' ? saved.block : undefined
  }

  const moveWrapper = (from: number, to: number, side: Side): void => {
    const [source, target, original] = [saveBlocks[from]!, generatedAt(to), originalAt(from)]
    if (!target) return
    delete target.sdtShell
    const own = generatedAt(from)
    const xml = original && xmlOf(source, original)
    const shell = own ? own.sdtShell : xml ? wrapperWithNested(original!) : undefined
    if (!shell || (original && enterInControl(original))) return
    target.sdtShell = { ...shell, openXml: '', closeXml: '', [side]: shell[side] }
    if (own) own.sdtShell = { ...shell, [side]: '' }
    else {
      const end = xml!.length - shell.closeXml.length
      const rest = side === 'openXml' ? xml!.slice(shell.openXml.length) : xml!.slice(0, end)
      saveBlocks[from] = withXml(source, original!, rest)
    }
    if (side === 'closeXml') closeMovedTo.set(from, to)
    for (const emits of groupEmits.values()) {
      const place = emits.findIndex((emit) => emit.at === from)
      if (place < 0) continue
      const emit = emits[place]!
      const moved = { at: to, idx: emit.idx, open: false, close: false }
      if (side === 'openXml') [moved.open, emit.open] = [emit.open, false]
      else [moved.close, emit.close] = [emit.close, false]
      emits.splice(side === 'openXml' ? place : place + 1, 0, moved)
      return
    }
  }

  const joinParts = (idx: number, original: Block): void => {
    const at = saveBlocks.length - 1
    const parts = partsAt.get(idx) ?? []
    const previous = parts.at(-1)
    const isNext =
      previous !== undefined &&
      indexAt.slice(previous + 1, at).every((other) => (other ?? idx) <= idx)
    partsAt.set(idx, isNext ? [...parts, at] : [at])
    const owner = positionOfIndex.get(idx)
    if (previous !== undefined && !isNext) delete generatedAt(at)?.sdtShell
    if (!isNext || owner === undefined) return
    if (owner === at) return moveWrapper(at, parts[0]!, 'openXml')
    let closing = previous
    while (closeMovedTo.has(closing)) closing = closeMovedTo.get(closing)!
    moveWrapper(closing, at, 'closeXml')
    const taken = withoutSectPr(saveBlocks[previous]!, original)
    const last = generatedAt(at)
    if (!taken || !last) return
    saveBlocks[previous] = taken.block
    Object.assign(last, { sectPr: taken.sectPr, sectionDocxIndex: idx })
  }

  const joinReturned = (at: number): void => {
    const isReturned = indexAt[at] === null && generatedAt(at)?.sdtShell?.group !== undefined
    const isSame = controlAt[at] !== undefined && controlAt[at - 1] === controlAt[at]
    if (!isSame && returned.length > 0) {
      alone.push(returned)
      returned = []
    }
    if (isReturned && (!isSame || returned.length > 0)) returned.push(at)
    else if (isReturned) moveWrapper(at - 1, at, 'closeXml')
    else if (returned.length > 0) {
      for (const each of returned) delete generatedAt(each)?.sdtShell
      moveWrapper(at, returned[0]!, 'openXml')
      returned = []
    }
  }

  return {
    add(docxIndex: number | null): void {
      const at = saveBlocks.length - 1
      indexAt[at] = docxIndex
      const original = originalAt(at)
      controlAt[at] = controlOf(generatedAt(at)?.sdtShell ?? original?.sdtShell)
      if (original) joinParts(docxIndex!, original)
      joinReturned(at)
    },
    finish(): void {
      for (const run of [...alone, returned]) {
        const blocks = run.flatMap((at) => generatedAt(at) ?? [])
        const shells = blocks.flatMap(({ sdtShell }) => sdtShell ?? [])
        if (isBalanced(shells.map(({ openXml, closeXml }) => openXml + closeXml).join(''))) continue
        for (const block of blocks) delete block.sdtShell
        const shell = shells.find(({ openXml }) => openXml)
        if (!shell) continue
        const closeXml = '</w:sdtContent></w:sdt>'.repeat(shell.openXml.split('<w:sdt>').length - 1)
        blocks[0]!.sdtShell = { ...shell, closeXml: '' }
        blocks.at(-1)!.sdtShell = {
          ...shell,
          openXml: blocks.length > 1 ? '' : shell.openXml,
          closeXml,
        }
      }
    },
  }
}

const controlOf = (shell: SdtShell | undefined): string | undefined =>
  shell && JSON.stringify([shell.id, shell.tag, shell.alias])

export function refreshedWrapper(now: SdtShell, original: Block | undefined): SdtShell {
  const before = original?.sdtShell
  return before && controlOf(before) === controlOf(now) ? { ...before } : now
}

function isBalanced(xml: string): boolean {
  let depth = 0
  for (const [tag] of xml.matchAll(/<\/?w:sdt[\s>]/g)) {
    depth += tag.startsWith('</') ? -1 : 1
    if (depth < 0) return false
  }
  return depth === 0
}

function wrapperWithNested({ sdtShell, sdtShells, originalXml }: Block): SdtShell | undefined {
  const inner = sdtShells?.at(-1)
  if (!sdtShell || sdtShell.group !== undefined || !inner || !originalXml) return sdtShell
  const openXml = originalXml.slice(0, inner.openOffset! + inner.openXml.length)
  return { ...sdtShell, openXml, closeXml: originalXml.slice(inner.closeOffset) }
}

/** the w:sectPr of a paragraph, which can have another one inside, in a w:sectPrChange */
export const sectPrOf = (pPr: string | undefined): string | undefined =>
  /<w:sectPr\b[^>]*\/>|<w:sectPr\b[\s\S]*<\/w:sectPr>/.exec(pPr ?? '')?.[0]

function withoutSectPr(
  saved: SaveBlock,
  original: Block,
): { block: SaveBlock; sectPr: string } | null {
  if (saved.kind === 'generated') {
    const { sectPr = sectPrOf(saved.block.rawPPr), sectionDocxIndex: _, ...block } = saved.block
    if (!sectPr) return null
    if (block.rawPPr) block.rawPPr = block.rawPPr.replace(sectPr, '')
    return { block: { ...saved, block }, sectPr }
  }
  const xml = xmlOf(saved, original)
  const sectPr = xml && sectPrOf(pPrIn(xml))
  if (!sectPr) return null
  return { block: withXml(saved, original, xml.replace(sectPr, '')), sectPr }
}

export const pPrIn = (xml: string): string | undefined =>
  rawPPrOf(xml.slice(xml.search(/<w:p[\s/>]/)))

const xmlOf = (saved: SaveBlock, original: Block): string | null =>
  saved.kind === 'original' ? original.originalXml : saved.kind === 'xml' ? saved.xml : null

const withXml = (saved: SaveBlock, original: Block, xml: string): SaveBlock => ({
  kind: 'xml',
  xml,
  docxIndex: original.docxIndex!,
  ...(saved.revision ? { revision: saved.revision } : {}),
})
