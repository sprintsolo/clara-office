import type { Block, SaveBlock, SdtShell } from '@genoffice/docx-engine'

/** Modified by clara-office: a new file. */
/** `returned`: the control of a block that undo brought back after a save without it */
export type InControl = {
  shell: SdtShell | undefined
  isNew: boolean
  hasPlaceOf: number | null
  returned?: SdtShell
}
type Anchor = { docxIndex: number; docxEpoch: number | null }
type NodeShell = SdtShell & { tookPlaceOf?: Anchor }
type Attrs = { attrs?: Record<string, unknown> }
type Ends = Pick<SdtShell, 'openXml' | 'closeXml'>

const NONE: Ends = { openXml: '', closeXml: '' }
const CONTENT = /<w:(?:p|tbl)(?=[\s/>])[\s\S]*(?:<\/w:(?:p|tbl)>|<w:p(?:\s[^>]*)?\/>)/
/** The kinds that take one paragraph at most (ISO/IEC 29500-1, 17.5.2), and the check box of Word */
export const HOLDS_ONE_PARAGRAPH =
  /<w:(?:text|date|dropDownList|comboBox|picture)(?=[\s/>])|<w14:checkbox(?=[\s/>])/

export function sdtShellOf({ attrs }: Attrs): NodeShell | undefined {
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

const isAlike = (one: SdtShell, other: SdtShell) =>
  isSameControl({ ...one, group: other.group }, other)

/** `sdtShell` of a paragraph in several controls is the outermost alone, unless it has a group */
export function shellAround({ sdtShell, sdtShells }: Block): SdtShell | undefined {
  if (!sdtShell || !sdtShells || sdtShell.group !== undefined) return sdtShell
  const openXml = sdtShells.map((each) => each.openXml).join('')
  const closeXml = sdtShells.map((each) => each.closeXml).reverse()
  return { ...sdtShell, openXml, closeXml: closeXml.join('') }
}

/** undo gives a block the ends back that it had before a save, and the file may have others now */
export function refreshedShell(shell: NodeShell | undefined, original: Block | undefined) {
  const now = original && shellAround(original)
  return shell && now && isAlike(shell, now) ? { ...now } : shell
}

export const anchorOf = ({ attrs }: Attrs): Anchor | undefined =>
  typeof attrs?.docxIndex === 'number'
    ? { docxIndex: attrs.docxIndex, docxEpoch: (attrs.docxEpoch as number | null) ?? null }
    : sdtShellOf({ attrs })?.tookPlaceOf

export function areInOneControl(nodes: readonly Attrs[]): boolean {
  const controls = nodes.map((node) => {
    const shell = sdtShellOf(node)
    return shell && (shell.group ?? JSON.stringify(anchorOf(node)))
  })
  return controls[0] !== undefined && controls.every((control) => control === controls[0])
}

const CONTENT_START = '<w:sdtContent>'
const CLOSE = '</w:sdtContent></w:sdt>'
const xmlOf = (shells: readonly SdtShell[]) =>
  shells.map(({ openXml, closeXml }) => openXml + closeXml).join('')
const areBalanced = (shells: readonly SdtShell[]) =>
  xmlOf(shells).split('<w:sdt>').length === xmlOf(shells).split('</w:sdt>').length

type Returned = { from: number; to: number; host: number; shells: SdtShell[] }

/** Undo can bring back some paragraphs of a control, and the file closes it before or after them */
function withReturned(
  saveBlocks: SaveBlock[],
  inControls: readonly InControl[],
  originals: ReadonlyMap<number, Block>,
) {
  const all = [...inControls]
  const joined: Returned[] = []
  for (let from = 0, to = 0; from < all.length; from = ++to) {
    const first = all[from]!.returned
    if (!first) continue
    const isRest = ({ returned }: InControl) =>
      returned && !returned.openXml && isAlike(returned, first)
    while (to + 1 < all.length && isRest(all[to + 1]!)) to++
    const shells = all.slice(from, to + 1).map(({ returned }) => returned!)
    const last = shells.at(-1)!
    const beside = [first.openXml ? -1 : from - 1, to + 1]
    const host = beside.find((at) => all[at]?.shell && isAlike(all[at].shell, first))
    const written = originals.get(all[host ?? -1]?.hasPlaceOf ?? -1)?.originalXml
    const isInside =
      host !== undefined && (!first.openXml || !last.closeXml || written?.startsWith(xmlOf(shells)))
    if (isInside) {
      all.fill({ ...all[host!]!, isNew: true }, from, to + 1)
      joined.push({ from, to, host: host!, shells })
    } else if (!first.openXml || !last.closeXml || !areBalanced(shells))
      for (let at = from; at <= to; at++) {
        const block = saveBlocks[at]!
        if (block.kind !== 'generated') continue
        const closeXml = CLOSE.repeat(first.openXml.split('<w:sdt>').length - 1)
        block.block.sdtShell = {
          ...first,
          openXml: at === from ? first.openXml : '',
          closeXml: at === to ? closeXml : '',
        }
      }
  }
  return { blocks: all, joined }
}

export function wrapControlsAroundNewBlocks(
  saveBlocks: SaveBlock[],
  inControls: readonly InControl[],
  originals: ReadonlyMap<number, Block>,
): void {
  const { blocks, joined } = withReturned(saveBlocks, inControls, originals)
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

  const isWritten = ({ shell, hasPlaceOf }: InControl) =>
    blocks.some((block) => block.shell && !block.isNew && block.hasPlaceOf === hasPlaceOf) ||
    saveBlocks.some(
      (block) => block.kind === 'generated' && block.block.sdtShell?.openXml === shell!.openXml,
    )

  const isEndBetween = (one: number, other: number) => {
    for (let at = Math.min(one, other); at < Math.max(one, other); at++)
      if (originals.get(at)?.sdtShell?.closeXml) return true
    return false
  }

  let run: number[] = []
  let fromFile: number | undefined
  const finish = () => {
    const [first, last] = [run[0], run.at(-1)]
    const isWhole = (block: InControl) => block.shell!.group === undefined && !isWritten(block)
    if (
      first !== undefined &&
      (fromFile === undefined ? isWhole(blocks[first]!) : run.length > 1)
    ) {
      const shell = blocks[fromFile ?? first]!.shell!
      const ends = fromFile === undefined ? shell : takeEnds(fromFile)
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
  for (const [at, { shell, isNew, hasPlaceOf }] of blocks.entries()) {
    if (!shell && isNew) continue
    const previous = blocks[run.at(-1) ?? at]!
    const old = fromFile === undefined ? undefined : blocks[fromFile]!
    const isInSame =
      hasPlaceOf === previous.hasPlaceOf ||
      (shell?.group !== undefined &&
        shell.group === previous.shell?.group &&
        !isEndBetween(hasPlaceOf!, previous.hasPlaceOf!))
    const hasEnded = isNew && !!old?.shell?.closeXml && old.hasPlaceOf !== hasPlaceOf
    const startsAnew = !isNew && (!!old || (!!shell?.openXml && previous.hasPlaceOf !== hasPlaceOf))
    if (!isInSame || hasEnded || startsAnew) finish()
    if (!shell) continue
    run.push(at)
    if (!isNew) fromFile = at
  }
  finish()

  // A save gives the ends that a deleted paragraph had to the one beside it. They go back here.
  for (const { from, to, host, shells } of joined) {
    const [xml, isBehind] = [xmlOf(shells), host < from]
    const edge = isBehind ? to : from
    const ends = takeEnds(edge)
    const given = isBehind ? ends.closeXml : ends.openXml
    const isTheirs = xml
      ? isBehind
        ? given.endsWith(xml)
        : given.startsWith(xml)
      : isBehind && given.endsWith(CONTENT_START)
    if (!isTheirs) {
      putEnds(edge, shells[0]!, ends)
      continue
    }
    shells.forEach((shell, at) => putEnds(from + at, shell, shell))
    const { openXml, closeXml } = takeEnds(host)
    putEnds(host, shells[0]!, {
      openXml: isBehind ? openXml : given.slice(xml.length) + openXml,
      closeXml: isBehind ? closeXml + given.slice(0, given.length - xml.length) : closeXml,
    })
  }
}
