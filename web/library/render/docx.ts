import { parseDocx, readSections, type Block, type ParsedDoc } from '@genoffice/docx-engine'
import { assertZipInflatesWithinLimits } from '@genoffice/zip-gate'
import { PDFDocument } from 'pdf-lib'
import { addPdfInternalLinks } from '../../../apps/docs/src/main/pdf-links'
import {
  docTextWeight,
  docWeight,
  openTierFor,
} from '../../../apps/docs/src/renderer/large-document'
import type { PdfInternalLink } from '../../../apps/docs/src/shared/ipc'
import type { Office } from './browser'
import type { Place } from './contract'
import {
  blocksReferringTo,
  COMMENTS,
  commentsLeftOut,
  hasEntry,
  fontsNamedIn,
  hasHiddenText,
  headerParts,
  isInFile,
  letteringsOf,
  NOTES,
  partsOfSheets,
  textParts,
} from './document'
import { exportFrom } from './editor'
import { findSubstitutes } from './fonts'
import {
  allDifferent,
  failed,
  LINKED_PICTURE,
  PICTURE_NOT_DRAWN,
  notOpened,
  pagesWhere,
  Refusal,
  unsupported,
  type Printed,
} from './printed'
import { readSheets, rowsOfSheets, type BlockOfText, type Sheet } from './sheets'

const TWIPS_PER_INCH = 1440
async function join(parts: readonly Buffer[], links: PdfInternalLink[] = []): Promise<Uint8Array> {
  if (parts.length === 1 && !links.length) return parts[0]!
  const [first, ...others] = parts
  const whole = await PDFDocument.load(first!)
  for (const part of others) {
    const pdf = await PDFDocument.load(part)
    for (const page of await whole.copyPages(pdf, pdf.getPageIndices())) whole.addPage(page)
  }
  addPdfInternalLinks(whole, links)
  return whole.save()
}

const NEVER_SHOWN = /^(?:docProps|customXml)\//

async function open(source: Uint8Array): Promise<ParsedDoc> {
  try {
    await assertZipInflatesWithinLimits(source)
    return await parseDocx(source)
  } catch (error) {
    throw notOpened(error as Error)
  }
}

export async function printDocument(
  source: Uint8Array,
  openOffice: () => Promise<Office>,
): Promise<Printed> {
  const parsed = await open(source)
  if (openTierFor(docWeight(parsed.blocks), docTextWeight(parsed.blocks)) === 'refuse')
    throw new Refusal({
      status: 'tooLarge',
      limit: 'size',
      reason: 'The document has more text and cells than GenOffice opens.',
    })
  const blocks = parsed.blocks.filter(({ hidden }) => !hidden)
  const blockOf: Record<string, BlockOfText> = Object.fromEntries(
    blocks.map(({ docxIndex, table }, block) => [
      String(docxIndex),
      { block, rows: table?.rows.length ?? 0 },
    ]),
  )

  const office = await openOffice()
  const page = await office.newPage()
  const inspector = await page.context().newCDPSession(page)
  const sheetOf = new Map<number, Sheet>()
  const commentsShown: string[] = []
  const printed: Buffer[] = []
  let pdf: Uint8Array | undefined
  const print = async (width: number, height: number, scale = 1) => {
    const part = await page.evaluate(readSheets, blockOf)
    for (const [index, sheet] of part.sheets) sheetOf.set(index, sheet)
    commentsShown.push(...part.commentsShown)
    const pdf = await page.pdf({
      width: `${width / TWIPS_PER_INCH}in`,
      height: `${height / TWIPS_PER_INCH}in`,
      printBackground: true,
      scale,
    })
    const count = (await PDFDocument.load(pdf)).getPageCount()
    if (count < part.sheets.length)
      return { error: `Only ${count} of ${part.sheets.length} pages were printed.` }
    return { pdf }
  }
  const report = await exportFrom(
    office,
    {
      page,
      format: 'docx',
      headlessExport: { outPath: '/work/document.pdf', format: 'pdf' },
      answers: {
        async exportPdf(
          _name: string,
          width: number,
          height: number,
          path: string,
          scale?: number,
          links?: PdfInternalLink[],
        ) {
          const job = await print(width, height, scale)
          if ('error' in job) return { ok: false, ...job }
          pdf = await join([job.pdf], links)
          return { ok: true, path }
        },
        async printPdfBuffer(width: number, height: number, scale?: number) {
          const job = await print(width, height, scale)
          if ('error' in job) return { ok: false, ...job }
          return { ok: true, base64: String(printed.push(job.pdf)) }
        },
        async saveMergedPdf(
          _name: string,
          numbers: string[],
          path: string,
          links?: PdfInternalLink[],
        ) {
          pdf = await join(
            numbers.map((number) => printed[Number(number) - 1]!),
            links,
          )
          return { ok: true, path }
        },
        captureWindow: () => null,
        collectPrintGarbage: () => inspector.send('HeapProfiler.collectGarbage'),
      },
    },
    source,
  )
  if (!report.ok || !pdf)
    throw new Refusal(failed(sheetOf.size ? 'save' : 'open', report.error ?? 'No PDF came.'))

  const { names, texts } = textParts(source)
  const named = fontsNamedIn(texts)
  const sheets = [...sheetOf.entries()].sort(([a], [b]) => a - b).map(([, sheet]) => sheet)
  const substitutedFonts = await findSubstitutes(
    page,
    sheets.flatMap(({ letters }) => letters.flatMap((each) => letteringsOf(each, named))),
  )
  await office.close()

  const rows = rowsOfSheets(sheets)
  const headers = headerParts(texts)
  const partsOf = partsOfSheets(parsed, blocks, sheets, headers)
  const storyParts = [...headers.values(), ...Object.values(NOTES)]
  const sections = readSections(parsed)
  const pagesWithAny = (some: readonly number[]) =>
    pagesWhere(sheets, (sheet) => some.some((block) => sheet.blocks.includes(block)))
  const pagesOf = (place: Place): number[] | undefined => {
    if ('block' in place) {
      if (!isInFile(blocks, place)) return
      const { block, row } = place
      return row === undefined
        ? pagesWithAny([block])
        : pagesWhere(rows, (seen) => seen.some((each) => each.block === block && each.row === row))
    }
    if ('section' in place) {
      const section = sections[place.section]
      return (
        section &&
        pagesWithAny(
          [...blocks.entries()].flatMap(([block, { docxIndex }]) =>
            docxIndex! >= section.firstBlockIndex && docxIndex! <= section.lastBlockIndex
              ? [block]
              : [],
          ),
        )
      )
    }
    if (!('part' in place) || !names.has(place.part)) return
    const { part } = place
    const id = 'id' in place ? place.id : undefined
    if (id !== undefined && !hasEntry(texts.get(part) ?? '', id)) return
    if (part === COMMENTS) return pagesWithAny(blocksReferringTo(blocks, part, id))
    if (NEVER_SHOWN.test(part)) return []
    if (!storyParts.includes(part))
      throw new Refusal(unsupported(`It is not known which pages show "${part}".`))
    const pages = pagesWhere(
      sheets.map(({ stories }, page) => stories.map((story) => partsOf[page]![story])),
      (shown) => shown.includes(part),
    )
    if (part !== NOTES.footnotes || id === undefined) return pages
    const near = pagesWithAny(blocksReferringTo(blocks, part, id))
    return pages.filter((page) => near.includes(page))
  }

  const blocksWhere = (holds: (block: Block) => boolean): Place[] =>
    [...blocks.entries()].filter(([, block]) => holds(block)).map(([block]) => ({ block }))
  const picturesNotDrawn = sheets.flatMap(({ picturesNotDrawn }, page) =>
    picturesNotDrawn.map((at): Place =>
      typeof at === 'number' ? { block: at } : { part: partsOf[page]![at]! },
    ),
  )
  const leave = (places: Place[], what: string) =>
    allDifferent(places).map((place) => ({ place, what }))
  return {
    pdf,
    shows: sheets.map((sheet, page) =>
      sheet.blocks.flatMap((block): Place[] =>
        blocks[block]!.table ? rows[page]!.filter((each) => each.block === block) : [{ block }],
      ),
    ),
    substitutedFonts,
    leftOut: [
      ...leave(commentsLeftOut(parsed, blocks, commentsShown), 'comment'),
      ...leave(blocksWhere(hasHiddenText), 'hidden text'),
      ...leave(
        [
          ...blocksWhere(({ originalXml }) => LINKED_PICTURE.test(originalXml ?? '')),
          ...storyParts
            .filter((part) => LINKED_PICTURE.test(texts.get(part) ?? ''))
            .map((part) => ({ part })),
          ...picturesNotDrawn,
        ],
        PICTURE_NOT_DRAWN,
      ),
    ],
    pagesOf,
  }
}
