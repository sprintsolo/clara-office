import type { Block, SaveBlock, SdtShell } from '@genoffice/docx-engine'

/** Modified by clara-office: a new file. */
/** `partOf`: the docxIndex of the paragraph that was split, when another part takes its place */
export type InControl = { shell: SdtShell | undefined; isNew: boolean; partOf?: number }
type Ends = Pick<SdtShell, 'openXml' | 'closeXml'>

const NONE: Ends = { openXml: '', closeXml: '' }
const CONTENT = /<w:(?:p|tbl)(?=[\s/>])[\s\S]*(?:<\/w:(?:p|tbl)>|<w:p(?:\s[^>]*)?\/>)/
/** The kinds that take one paragraph at most (ISO/IEC 29500-1, 17.5.2), and the check box of Word */
export const HOLDS_ONE_PARAGRAPH =
  /<w:(?:text|date|dropDownList|comboBox|picture)(?=[\s/>])|<w14:checkbox(?=[\s/>])/

export function sdtShellOf({ attrs }: { attrs?: Record<string, unknown> }): SdtShell | undefined {
  if (!attrs?.sdtShell) return undefined
  try {
    const parsed = JSON.parse(String(attrs.sdtShell))
    return parsed && typeof parsed === 'object' ? parsed : undefined
  } catch {
    return undefined
  }
}

export const isSameControl = (one: SdtShell, other: SdtShell) =>
  one.id || other.id
    ? one.id === other.id
    : one.group === other.group && one.tag === other.tag && one.alias === other.alias

/** undo gives a block the ends back that it had before a save, and the file may have others now */
export function refreshedShell(
  shell: SdtShell | undefined,
  original: Block | undefined,
): SdtShell | undefined {
  const now = original?.sdtShell
  return shell && now && isSameControl({ ...shell, group: now.group }, now) ? { ...now } : shell
}

const CLOSE = '</w:sdtContent></w:sdt>'
/** the ends for blocks that undo brings back when the file has nothing of their control */
function endsOfReturned(shells: readonly (SdtShell | undefined)[]): Ends {
  const openXml = shells.find((shell) => shell?.openXml)?.openXml
  if (!openXml) return NONE
  return { openXml, closeXml: CLOSE.repeat(openXml.split('<w:sdt>').length - 1) }
}

export function wrapControlsAroundNewBlocks(
  saveBlocks: SaveBlock[],
  blocks: readonly InControl[],
  originals: ReadonlyMap<number, Block>,
): void {
  const takeEnds = (at: number): Ends => {
    const block = saveBlocks[at]!
    if (block.kind === 'generated') {
      const { openXml, closeXml } = block.block.sdtShell ?? NONE
      return { openXml, closeXml }
    }
    const xml =
      block.kind === 'original'
        ? originals.get(block.docxIndex)?.originalXml
        : block.kind === 'xml'
          ? block.xml
          : undefined
    const content = CONTENT.exec(xml ?? '')
    if (!content || (block.kind !== 'original' && block.kind !== 'xml')) return NONE
    const { docxIndex, revision } = block
    saveBlocks[at] = {
      ...(block.kind === 'xml' ? block : { docxIndex, ...(revision && { revision }) }),
      kind: 'xml',
      xml: content[0],
    }
    return {
      openXml: xml!.slice(0, content.index),
      closeXml: xml!.slice(content.index + content[0].length),
    }
  }
  const putEnds = (at: number, shell: SdtShell, { openXml, closeXml }: Ends) => {
    const block = saveBlocks[at]!
    if (block.kind === 'generated') block.block.sdtShell = { ...shell, openXml, closeXml }
    else if (block.kind === 'xml') block.xml = openXml + block.xml + closeXml
  }

  const membersOf = new Map<number, number[]>()
  for (const { docxIndex, sdtShell } of originals.values())
    if (sdtShell?.group !== undefined && docxIndex !== null)
      membersOf.set(sdtShell.group, [...(membersOf.get(sdtShell.group) ?? []), docxIndex])
  const indexOf = (at: number) => {
    const block = saveBlocks[at]!
    return 'docxIndex' in block ? block.docxIndex : undefined
  }
  const isAtEdge = (at: number, side: 0 | -1) => {
    const members = membersOf.get(blocks[at]!.shell?.group ?? -1)
    return !members || members.at(side) === indexOf(at)
  }

  let run: number[] = []
  let fromFile: number | undefined
  const finish = () => {
    const [first, last] = [run[0], run.at(-1)]
    if (first !== undefined && (fromFile === undefined || run.length > 1)) {
      const shell = blocks[fromFile ?? first]!.shell!
      const ends =
        fromFile !== undefined
          ? takeEnds(fromFile)
          : blocks[first]!.partOf !== undefined
            ? NONE
            : shell.group === undefined
              ? shell
              : endsOfReturned(run.map((at) => blocks[at]!.shell))
      const holder = HOLDS_ONE_PARAGRAPH.test(ends.openXml) ? (fromFile ?? first) : undefined
      for (const at of run)
        putEnds(at, shell, {
          openXml: at === (holder ?? first) ? ends.openXml : '',
          closeXml: at === (holder ?? last) ? ends.closeXml : '',
        })
    }
    run = []
    fromFile = undefined
  }
  for (const [at, { shell, isNew, partOf }] of blocks.entries()) {
    if (!shell && isNew) continue
    const first = blocks[run[0] ?? at]!.shell
    const old = fromFile === undefined ? undefined : blocks[fromFile]!.shell
    const isRestOfReturned = isNew && !!shell && shell.group !== undefined && !shell.openXml
    const isInSame =
      shell &&
      first &&
      isSameControl(isRestOfReturned ? { ...shell, group: first.group } : shell, first)
    const hasEnded =
      isNew && !!old?.closeXml && old.closeXml !== shell?.closeXml && !isAtEdge(fromFile!, -1)
    const isOther = !!shell?.openXml && shell.openXml !== first?.openXml && !isAtEdge(at, 0)
    const startsAnew = !isNew && (!!old || isOther)
    const isPartOfOther =
      partOf !== undefined && fromFile !== undefined && indexOf(fromFile) !== partOf
    if (!isInSame || hasEnded || startsAnew || isPartOfOther) finish()
    if (!shell) continue
    run.push(at)
    if (!isNew) fromFile = at
  }
  finish()
}
