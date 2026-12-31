import type { RangeBounds } from '@genoffice/xlsx-gateway/domain/cell-address'
import { assertZipInflatesWithinLimits } from '@genoffice/zip-gate'
import type { Page } from 'playwright-core'
import { joinPdfs } from '../../../apps/sheets/src/main/pdf-join'
import { en } from '../../../apps/sheets/src/renderer/i18n/app/en'
import type {
  WorkbookExportPdfRequest,
  WorkbookExportPdfResult,
} from '../../../apps/sheets/src/shared/desktop-api'
import { storeMissingValues } from '../files/xlsx/recalculate'
import type { Office } from './browser'
import type { Place, SheetPlace } from './contract'
import { letteringsOf } from './document'
import { exportFrom } from './editor'
import { defineIsEmpty } from './empty-picture'
import { findSubstitutes } from './fonts'
import {
  putMarks,
  readCellsOnPages,
  readLetters,
  readPictures,
  type PicturesOnPaper,
} from './paper'
import { failed, notOpened, pagesWhere, PICTURE_NOT_DRAWN, Refusal, type Printed } from './printed'
import {
  completeScreen,
  drawMarks,
  findSheetsOfPages,
  findVisualsWithMetafile,
  readBlob,
  readLeftOut,
  watchWorkbook,
  type PageOfSheet,
} from './screen'
import type { Letters } from './sheets'
import { boundsOf, placeOf, readWorkbook, type SheetOfFile, type WorkbookOfFile } from './workbook'

const WAIT_FOR_THE_SCREEN_MS = 5000

const isSheetPlace = (place: Place): place is SheetPlace => 'sheet' in place

function runsOf(inOrder: readonly number[]): [first: number, last: number][] {
  const runs: [number, number][] = []
  for (const index of inOrder) {
    const run = runs.at(-1)
    if (run?.[1] === index - 1) run[1] = index
    else runs.push([index, index])
  }
  return runs
}

function placesOn({ sheet, rowsShown, columnsShown }: PageOfSheet): SheetPlace[] {
  const columns = runsOf(columnsShown)
  return runsOf(rowsShown).flatMap(([startRow, endRow]) =>
    columns.map(([startColumn, endColumn]) =>
      placeOf(sheet, { startRow, endRow, startColumn, endColumn }),
    ),
  )
}

const overlaps = (a: RangeBounds, b: RangeBounds) =>
  a.startRow <= b.endRow &&
  a.endRow >= b.startRow &&
  a.startColumn <= b.endColumn &&
  a.endColumn >= b.startColumn

function pagesHolding(
  { parts, sheets, partsOf }: WorkbookOfFile,
  pages: readonly PageOfSheet[],
  place: Place,
): number[] | undefined {
  if (isSheetPlace(place)) {
    const named = sheets.find(({ name }) => name === place.sheet)
    if (!named) return
    const cells: RangeBounds | undefined =
      place.range === undefined
        ? { startRow: 0, endRow: Infinity, startColumn: 0, endColumn: Infinity }
        : boundsOf(place.range)
    if (!cells) return
    const areas = [cells, ...named.merged.filter((merged) => overlaps(merged, cells))]
    return pagesWhere(
      pages,
      ({ sheet, rowsShown, columnsShown }) =>
        sheet === place.sheet &&
        areas.some(
          ({ startRow, endRow, startColumn, endColumn }) =>
            rowsShown.some((row) => row >= startRow && row <= endRow) &&
            columnsShown.some((column) => column >= startColumn && column <= endColumn),
        ),
    )
  }
  if (!('part' in place) || !parts.has(place.part)) return
  const holders = sheets.filter(({ part }) => partsOf(part).has(place.part))
  return pagesWhere(pages, ({ sheet }) => holders.some(({ name }) => name === sheet))
}

async function serveBlobs(office: Office, editor: Page, html: string): Promise<string> {
  const ADDRESS = /blob:[^\s"'&()]+/g
  const served = new Map<string, string>()
  for (const address of new Set(html.match(ADDRESS))) {
    const name = `blobs/${address.split('/').at(-1)}`
    const bytes = await editor.evaluate(readBlob, address)
    if (bytes !== null) served.set(address, office.serve(name, Buffer.from(bytes, 'base64')))
  }
  return html.replace(ADDRESS, (address) => served.get(address) ?? address)
}

/** GenOffice shows a stored value where Univer can not calculate, and openpyxl stores none. */
async function open(source: Uint8Array) {
  try {
    await assertZipInflatesWithinLimits(source)
    const file = readWorkbook(source)
    if (!file.hasFormulaWithoutValue) return { file, bytes: source, without: [] }
    return { file, ...(await storeMissingValues(source)) }
  } catch (error) {
    throw notOpened(error as Error)
  }
}

export async function printWorkbook(
  source: Uint8Array,
  openOffice: () => Promise<Office>,
): Promise<Printed> {
  const { file, bytes, without } = await open(source)
  const office = await openOffice()
  const editor = await office.newPage()
  const paper = await office.newPage()
  await editor.addInitScript(watchWorkbook)
  const sheetsWithMetafiles = new Set(
    file.sheets.filter((sheet) => sheet.picturesInHeaders.areMetafiles).map(({ name }) => name),
  )
  const parts: Buffer[] = []
  const pages: PageOfSheet[] = []
  const letters: Letters[] = []
  const visualsShown: PicturesOnPaper['visuals'] = []
  const picturesInHeaders: number[] = []
  const sparklinesShown = new Set<string>()
  const cellIn = (sheet: string, row: number, column: number) => `${row}:${column}:${sheet}`
  const report = await exportFrom(
    office,
    {
      page: editor,
      format: 'xlsx',
      headlessExport: '/work/workbook.pdf',
      answers: {
        async exportPdf({ html }: WorkbookExportPdfRequest): Promise<WorkbookExportPdfResult> {
          await office.showContent(paper, await serveBlobs(office, editor, html))
          const cells = await paper.evaluate(readCellsOnPages)
          const found = await editor.evaluate(findSheetsOfPages, {
            firstPage: pages.length,
            cells,
          })
          if (!parts.length)
            await editor.evaluate(completeScreen, {
              sheetsWithSparklines: file.sheets
                .filter(({ hasSparklineToDraw }) => hasSparklineToDraw)
                .map(({ name }) => name),
              waitMs: WAIT_FOR_THE_SCREEN_MS,
            })
          const marks = await editor.evaluate(drawMarks, found)
          await paper.evaluate(putMarks, marks)
          for (const { page, host, kind } of marks)
            if (kind === 'sparkline')
              sparklinesShown.add(cellIn(found[page]!.sheet, host.row, host.column))
          pages.push(...found)
          letters.push(...(await paper.evaluate(readLetters)))
          await paper.evaluate(defineIsEmpty)
          const { visuals, seenInHeaders } = await paper.evaluate(readPictures, {
            visualsWithMetafile: await editor.evaluate(findVisualsWithMetafile),
            hasMetafilesInHeadersByPage: found.map(({ sheet }) => sheetsWithMetafiles.has(sheet)),
          })
          visualsShown.push(...visuals)
          picturesInHeaders.push(...seenInHeaders)
          parts.push(await paper.pdf({ preferCSSPageSize: true, printBackground: true }))
          return { canceled: false, path: '/work/workbook.pdf' }
        },
      },
    },
    bytes,
  )
  if (!report.ok || !parts.length) {
    const isOpen = await editor.evaluate(() => window.claraOpened !== undefined)
    const [status] = await editor.locator('.status-msg').allTextContents()
    if (status === en.appPrintTooLarge)
      throw new Refusal({ status: 'tooLarge', limit: 'size', reason: status })
    const reason = (isOpen && status) || report.error || 'No PDF came.'
    throw new Refusal(failed(isOpen ? 'save' : 'open', reason))
  }
  const leftOut = await editor.evaluate(readLeftOut, {
    pages,
    visualsShown,
    without,
    pictureNotDrawn: PICTURE_NOT_DRAWN,
  })
  const substitutedFonts = await findSubstitutes(
    paper,
    letters.flatMap((each) => letteringsOf(each, file.fonts)),
  )
  await office.close()

  const isShown = new Set(pages.map(({ sheet }) => sheet))
  const lacksPictureInHeader = (
    sheet: string,
    { odd, even, first }: SheetOfFile['picturesInHeaders'],
  ) =>
    pages.some((page, index) => {
      if (page.sheet !== sheet) return false
      const isFirst = pages[index - 1]?.sheet !== sheet
      const hasEvenNumber = index % 2 === 1
      const count = (isFirst ? first : undefined) ?? (hasEvenNumber ? even : undefined) ?? odd
      return picturesInHeaders[index]! < count
    })
  return {
    pdf: parts.length > 1 ? await joinPdfs(parts) : parts[0]!,
    shows: pages.map(placesOn),
    substitutedFonts,
    leftOut: [
      ...leftOut.map(({ sheet, range, what }) => ({ place: placeOf(sheet, range), what })),
      ...file.sheets
        .filter(({ name }) => isShown.has(name))
        .flatMap(({ name, sparklines, newerBars, newerIconSets, ...pictures }) => {
          const leave = (ranges: readonly (RangeBounds | undefined)[], what: string) =>
            ranges.map((range) => ({ place: placeOf(name, range), what }))
          return [
            ...leave(
              sparklines.filter(
                ({ startRow, startColumn }) =>
                  !sparklinesShown.has(cellIn(name, startRow, startColumn)),
              ),
              'sparkline',
            ),
            ...leave(newerBars, 'data bar'),
            ...leave(newerIconSets, 'icon set'),
            ...leave(pictures.picturesNotRead, PICTURE_NOT_DRAWN),
            ...leave(
              lacksPictureInHeader(name, pictures.picturesInHeaders) ? [undefined] : [],
              'picture in the header or footer',
            ),
          ]
        }),
    ],
    pagesOf: (place) => pagesHolding(file, pages, place),
  }
}
