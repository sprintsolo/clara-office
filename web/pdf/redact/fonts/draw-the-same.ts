import { PDFDict, PDFDocument, PDFObjectCopier, PDFRef } from 'pdf-lib'
import { chainPdfium, loadPdfium, withDocument } from '../../../../apps/pdf/src/main/text-edit'
import { itemsAt, name } from '../../compose/objects'
import { pixelsOf } from '../pixels'
import { codesOfFont } from './character-map'
import type { Numbers } from './numbers'

const [CELLS_ACROSS, CELL, SIZE] = [20, 48, 24]
const CELLS = CELLS_ACROSS ** 2

function sizeFor(font: PDFDict): number {
  const widths = itemsAt(font, 'Widths').map((width) =>
    Math.abs(Number(String(font.context.lookup(width)))),
  )
  const widest = Math.max(0, ...widths.filter(Number.isFinite))
  const matrix = itemsAt(font, 'FontMatrix').map((item) =>
    Number(String(font.context.lookup(item))),
  )
  return font.has(name('CharProcs')) && widest
    ? SIZE / (widest * Math.hypot(matrix[0]!, matrix[1]!))
    : SIZE
}

function sheetOf(
  document: PDFDocument,
  font: PDFRef,
  codes: readonly number[],
  size: number,
): string[] {
  const { bytesOf } = codesOfFont(document.context.lookup(font, PDFDict))
  return Array.from({ length: Math.ceil(codes.length / CELLS) }, (_, sheet) =>
    codes
      .slice(sheet * CELLS, (sheet + 1) * CELLS)
      .map((code, index) => {
        const [x, y] = [index % CELLS_ACROSS, Math.floor(index / CELLS_ACROSS)].map(
          (cell) => cell * CELL + 12,
        )
        const text = Buffer.from(bytesOf(code)).toString('hex')
        return `BT /F ${size} Tf ${x} ${y} Td <${text}${text}> Tj ET`
      })
      .join('\n'),
  )
}

type Letters = { font: PDFRef; codes: readonly number[]; size: number }

async function letterSheets(source: PDFDocument, letters: readonly Letters[]) {
  const document = await PDFDocument.create()
  const copier = PDFObjectCopier.for(source.context, document.context)
  for (const { font, codes, size } of letters) {
    const own = copier.copy(font)
    for (const content of sheetOf(document, own, codes, size)) {
      const page = document.addPage([CELLS_ACROSS * CELL, CELLS_ACROSS * CELL])
      page.node.setFontDictionary(name('F'), own)
      page.node.addContentStream(document.context.register(document.context.flateStream(content)))
    }
  }
  return {
    bytes: await document.save({ objectsPerTick: Infinity }),
    count: document.getPageCount(),
  }
}

export async function drawTheSame(
  before: Uint8Array,
  after: Uint8Array,
  fonts: ReadonlyMap<PDFRef, Numbers>,
): Promise<boolean> {
  const load = (bytes: Uint8Array) =>
    PDFDocument.load(bytes, { updateMetadata: false, parseSpeed: Infinity })
  const [first, second] = [await load(before), await load(after)]
  const used = Array.from(fonts, ([font, codes]) => ({ font, codes: [...codes] })).filter(
    ({ codes }) => codes.length,
  )
  if (!used.length) return true
  const letters = used.map(({ font, codes }) => {
    const size = sizeFor(first.context.lookup(font, PDFDict))
    return [0, 1].map((side) => ({ font, codes: codes.map((code) => code[side]!), size }))
  })
  const [old, now] = [
    await letterSheets(
      first,
      letters.map(([before]) => before!),
    ),
    await letterSheets(
      second,
      letters.map(([, after]) => after!),
    ),
  ]
  return chainPdfium(async () => {
    const pdfium = await loadPdfium()
    return withDocument(pdfium, old.bytes, (one) =>
      withDocument(pdfium, now.bytes, async (other) =>
        Array.from({ length: old.count }, (_, page) => page).every(
          (page) =>
            Buffer.compare(pixelsOf(pdfium, one, page, 1), pixelsOf(pdfium, other, page, 1)) === 0,
        ),
      ),
    )
  })
}
