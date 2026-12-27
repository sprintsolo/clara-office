import { IUndoRedoService, type IUndoRedoItem } from '@univerjs/core'
import { formatAddress, parseRange } from '@genoffice/xlsx-gateway/domain/cell-address'
import { placeholderSource, type RedactionIndex } from '../../apps/sheets/src/renderer/ai/redact'
import type { WorkbookReadContext } from '../../apps/sheets/src/renderer/ai/workbook-readers'
import { readCells } from '../../apps/sheets/src/renderer/ai/workbook-readers'
import { goTo, selection } from '../runtime/genoffice-control'
import type { AnswersToAgent } from '../runtime/protocol'
import { isViewing } from '../runtime/viewing'
import {
  boundsOf,
  findsHiddenBehind,
  whyOpsAreRefused,
  type Op,
  type WorkbookWithHiddenCells,
} from './sheets-hidden-cells'
import { keepingTheSelection } from './sheets-agent-selection'

const NOT_READY = 'the workbook is still being read: retry in a moment'
const USER_IS_TYPING =
  'the user is typing in a cell, and this command could lose what they type. Retry in a moment.'
const NOTHING_OF_YOURS =
  'there is no change of yours to undo: you made none, it was undone already, it was too large to keep, or the workbook was opened again'
const USER_EDITED_SINCE =
  'the user has edited since your last change, or while you made it, and undoing would take that back too. ' +
  'Nothing was undone. Read the cells again and correct your change with another one.'
const NOT_UNDONE = 'the workbook did not take the change back. Nothing was undone.'
const NO_PICTURES =
  'a picture cannot be put into a workbook by you, because the page loads none from another site and has no files of this computer. ' +
  'Ask the user to insert it.'
const USER_IS_HIDING =
  'the user is about to hide cells from you, and this command could change which. Read the cells again and retry in a moment.'
const SWITCHED_TO_VIEWING =
  'the workbook was switched to viewing during this command, so not all of it was carried out. Read the cells again.'
const FROM_HIDDEN_CELLS = placeholderSource('a result of what the user hides')
const MOST_CELLS_TO_SEARCH = 200_000

let context: WorkbookReadContext | undefined
export const readWorkbookThrough = (given: WorkbookReadContext): void => void (context = given)

function openWorkbook() {
  const univer = context?.univerRef.current
  const workbook = univer?.univerAPI.getActiveWorkbook()
  /** `null` until GenOffice has read from the file which cells are hidden. */
  const hidden: RedactionIndex | null | undefined = context?.redactionIndexRef?.current
  if (!univer || !workbook || !hidden) throw new Error(NOT_READY)
  return { univer, workbook, hidden }
}
export const idOfActiveSheet = (): string => openWorkbook().workbook.getActiveSheet().getSheetId()
export const untilHiddenCellsAreKnown = (): void => void openWorkbook()

function whyChangesWait(): string | undefined {
  if (openWorkbook().workbook.isCellEditing()) return USER_IS_TYPING
  if (document.querySelector('.redact-dialog')) return USER_IS_HIDING
  return undefined
}
export function refuseWhileUserIsAtIt(): void {
  const reason = whyChangesWait()
  if (reason) throw new Error(reason)
}
export function whyNothingCanChange(): { ok: false; reason: string } | null {
  const reason = isViewing() ? SWITCHED_TO_VIEWING : whyChangesWait()
  return reason === undefined ? null : { ok: false, reason }
}
export const afterSwitchToViewing = <T>(outcome: T) =>
  isViewing() ? { ok: false as const, reason: SWITCHED_TO_VIEWING } : outcome

function workbookWithHiddenCells(): WorkbookWithHiddenCells {
  const { workbook, hidden } = openWorkbook()
  const formulas = new Map<string, string[][] | null>()
  const allOf = (sheetId: string) => {
    const sheet = workbook.getSheetBySheetId(sheetId)
    if (!sheet) return null
    const [rows, columns] = [sheet.getLastRow() + 1, sheet.getLastColumn() + 1]
    if (rows * columns > MOST_CELLS_TO_SEARCH) return null
    return rows * columns > 0 ? sheet.getRange(0, 0, rows, columns).getFormulas() : []
  }
  const loading = context!.lazyWorkbookRef.current
  const hasAllFormulas = loading?.formulaMode === true && loading.flags.preloadComplete
  return {
    hidden,
    sheets: workbook.getSheets().map((sheet) => ({
      id: sheet.getSheetId(),
      name: sheet.getSheetName(),
    })),
    formulasIn(sheetId, { startRow, endRow, startColumn, endColumn }) {
      if (!formulas.has(sheetId)) formulas.set(sheetId, hasAllFormulas ? allOf(sheetId) : null)
      const rows = formulas.get(sheetId)
      return (
        rows &&
        rows
          .slice(startRow, endRow + 1)
          .flatMap((row) => row.slice(startColumn, endColumn + 1).filter((each) => each !== ''))
      )
    },
  }
}

export function refuseOps(ops: readonly Op[]): void {
  if (ops.some(({ op }) => op === 'add_image')) throw new Error(NO_PICTURES)
  const reason = whyOpsAreRefused(ops, workbookWithHiddenCells())
  if (reason) throw new Error(reason)
}

type Cell = { value: unknown; formula?: string }
export function withoutResultsOfHiddenCells(): <C extends Cell>(cell: C, sheetId: string) => C {
  if (openWorkbook().hidden.isEmpty) return (cell) => cell
  const showsHidden = findsHiddenBehind(workbookWithHiddenCells())
  return (cell, sheetId) =>
    cell.formula && showsHidden(cell.formula, sheetId)
      ? { ...cell, value: FROM_HIDDEN_CELLS, display: undefined }
      : cell
}

/** GenOffice copies the steps when it opens a saved workbook again, with what it does not know on them. */
type Step = IUndoRedoItem & { by?: 'agent' | 'agent and user' }
function undoableSteps(): Step[] {
  const { univer, workbook } = openWorkbook()
  const service = univer.univer.__getInjector().get(IUndoRedoService) as unknown as {
    _undoStacks: Map<string, Step[]>
  }
  return service._undoStacks.get(workbook.getId()) ?? []
}

const batchesOfAgent = new WeakSet<object>()
export const noteBatchOfAgent = (batch: object): void => void batchesOfAgent.add(batch)
export const isFromAgent = (batch: object): boolean => batchesOfAgent.has(batch)

const INPUT = ['keydown', 'pointerdown', 'pointerup', 'paste', 'cut', 'drop'] as const
/** Univer puts everything that happens until the batch ends into one step, what the user does too. */
export function watchStepOfAgent(): () => void {
  const before = undoableSteps().at(-1)
  let userTookPart = false
  const notice = ({ isTrusted }: Event) => void (userTookPart ||= isTrusted)
  for (const type of INPUT) window.addEventListener(type, notice, { capture: true })
  return () => {
    for (const type of INPUT) window.removeEventListener(type, notice, { capture: true })
    const step = undoableSteps().at(-1)
    if (step && step !== before) step.by = userTookPart ? 'agent and user' : 'agent'
  }
}

export function keepSelectionOfUser<T>(change: () => Promise<T>): Promise<T> {
  return keepingTheSelection(openWorkbook().univer.univer.__getInjector(), change)
}

async function undo(): Promise<{ undone: true }> {
  const refusal = whyNothingCanChange()
  if (refusal) throw new Error(refusal.reason)
  const steps = undoableSteps()
  const latest = steps.at(-1)
  if (latest?.by !== 'agent')
    throw new Error(steps.some(({ by }) => by) ? USER_EDITED_SINCE : NOTHING_OF_YOURS)
  const isDone = await keepSelectionOfUser(() => openWorkbook().univer.univerAPI.undo())
  if (!isDone) throw new Error(NOT_UNDONE)
  delete latest.by
  return { undone: true }
}

async function visibleSelection(): Promise<unknown> {
  const { workbook } = openWorkbook()
  const selected = (await selection()) as { range?: string; values?: unknown[][] }
  if (!selected.values) return selected
  const sheetId = workbook.getActiveSheet().getSheetId()
  const { startRow, startColumn } = boundsOf(selected.range!)
  const asAgentSees = withoutResultsOfHiddenCells()
  const values = selected.values.map((cells, row) =>
    cells.map((value, column) => {
      const address = formatAddress(startRow + row, startColumn + column)
      const cell = readCells(context!, [address], sheetId)[address]!
      const isHidden = openWorkbook().hidden.labelAt(sheetId, startRow + row, startColumn + column)
      const seen = asAgentSees(cell, sheetId)
      return isHidden === null && seen === cell ? value : seen.value
    }),
  )
  return { ...selected, values }
}

function refuseOutsideOfTheSheet(input: unknown): void {
  const { range: given, sheet: name } = input as { range: string; sheet?: string }
  const [, named, range] = /^(?:(.*)!)?([^!]*)$/.exec(given)!
  const wanted = name ?? named?.replace(/^'(.*)'$/, '$1').replaceAll("''", "'")
  const { workbook } = openWorkbook()
  const sheet = wanted
    ? workbook
        .getSheets()
        .find((each) => each.getSheetName().toLowerCase() === wanted.toLowerCase())
    : workbook.getActiveSheet()
  if (!sheet || !/^\$?[a-z]{1,3}\$?\d+(:\$?[a-z]{1,3}\$?\d+)?$/i.test(range!)) return
  const { endRow, endColumn } = parseRange(range!.replaceAll('$', ''))
  const [rows, columns] = [sheet.getMaxRows(), sheet.getMaxColumns()]
  if (endRow >= rows || endColumn >= columns)
    throw new Error(
      `${given} is outside of the sheet, which has ${rows} rows and ${columns} columns`,
    )
}

export const answersToAgent: AnswersToAgent = {
  undo,
  selection: visibleSelection,
  async goTo(input) {
    refuseWhileUserIsAtIt()
    refuseOutsideOfTheSheet(input)
    return goTo(input)
  },
}
