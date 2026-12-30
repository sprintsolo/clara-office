import { rawPPrOf, type Block, type SaveBlock } from '@genoffice/docx-engine'

// Modified by clara-office: a new file, a section ended with the first part of a paragraph that was split
export function moveSectionEnd(
  saveBlocks: SaveBlock[],
  from: number,
  to: number,
  original: Block,
): void {
  const last = saveBlocks[to]!
  const taken = withoutSectPr(saveBlocks[from]!, original)
  if (!taken || last.kind !== 'generated') return
  saveBlocks[from] = taken.block
  Object.assign(last.block, { sectPr: taken.sectPr, sectionDocxIndex: original.docxIndex })
}

export const sectPrOfBlock = ({ rawPPr, originalXml }: Block): string | undefined =>
  sectPrOf(rawPPr ?? pPrIn(originalXml ?? ''))

/** the w:sectPr of a paragraph, which can have another one inside, in a w:sectPrChange */
const sectPrOf = (pPr: string | undefined): string | undefined =>
  /<w:sectPr\b[^>]*\/>|<w:sectPr\b[\s\S]*<\/w:sectPr>/.exec(pPr ?? '')?.[0]

const pPrIn = (xml: string): string | undefined => rawPPrOf(xml.slice(xml.search(/<w:p[\s/>]/)))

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
  if (saved.kind !== 'original' && saved.kind !== 'xml') return null
  const xml = saved.kind === 'xml' ? saved.xml : (original.originalXml ?? '')
  const sectPr = sectPrOf(pPrIn(xml))
  if (!sectPr) return null
  const { revision } = saved
  const block: SaveBlock = {
    ...{ kind: 'xml', xml: xml.replace(sectPr, ''), docxIndex: original.docxIndex! },
    ...(revision && { revision }),
  }
  return { block, sectPr }
}
