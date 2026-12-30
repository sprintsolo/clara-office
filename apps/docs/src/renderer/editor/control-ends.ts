import type { Block, SaveBlock, SdtShell } from '@genoffice/docx-engine'

/** Modified by clara-office: a new file. */
export type InControl = { shell: SdtShell | undefined; isNew: boolean }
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

  let run: number[] = []
  let fromFile: number | undefined
  const finish = () => {
    const [first, last] = [run[0], run.at(-1)]
    if (first !== undefined && (fromFile === undefined || run.length > 1)) {
      const shell = blocks[fromFile ?? first]!.shell!
      const ends =
        fromFile !== undefined ? takeEnds(fromFile) : shell.group === undefined ? shell : NONE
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
  for (const [at, { shell, isNew }] of blocks.entries()) {
    if (!shell && isNew) continue
    const first = blocks[run[0] ?? at]!.shell
    const old = fromFile === undefined ? undefined : blocks[fromFile]!.shell
    const isInSame = shell && first && isSameControl(shell, first)
    const hasEnded = isNew && !!old?.closeXml && old.closeXml !== shell?.closeXml
    const startsAnew = !isNew && (!!old || (!!shell?.openXml && shell.openXml !== first?.openXml))
    if (!isInSame || hasEnded || startsAnew) finish()
    if (!shell) continue
    run.push(at)
    if (!isNew) fromFile = at
  }
  finish()
}
