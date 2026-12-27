import { IUndoRedoService, type IUndoRedoItem } from '@univerjs/core'
import { parseRange } from '@genoffice/xlsx-gateway/domain/cell-address'
import { placeholderSource, type RedactionIndex } from '../../apps/sheets/src/renderer/ai/redact'
import type { WorkbookReadContext } from '../../apps/sheets/src/renderer/ai/workbook-readers'
import { readCells } from '../../apps/sheets/src/renderer/ai/workbook-readers'
import { goTo, selection } from '../runtime/genoffice-control'
import { whyOpsAreRefused, type Op } from './sheets-hidden-cells'

const NOT_READY = 'the workbook is still being read: retry in a moment'
const USER_IS_TYPING =
  'the user is typing in a cell, and this command could lose what they type. Retry in a moment.'
const NOTHING_OF_YOURS =
  'there is no change of yours to undo: you made none, it was undone already, it was too large to keep, or the workbook was opened again'
const USER_EDITED_SINCE =
  'the user has edited since your last change, or while you made it, and undoing would take that back too. ' +
  'Nothing was undone. Read the cells again and correct your change with another one.'
const MOST_CELLS_TO_SEARCH = 20_000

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
export const untilHiddenCellsAreKnown = (): void => void openWorkbook()

export function refuseWhileTyping(): void {
  const { workbook } = openWorkbook()
  if (workbook.isCellEditing()) throw new Error(USER_IS_TYPING)
}

export function refuseWhatShowsHiddenCells(ops: readonly Op[]): void {
  const { workbook, hidden } = openWorkbook()
  const reason = whyOpsAreRefused(ops, {
    hidden,
    sheets: workbook.getSheets().map((sheet) => ({
      id: sheet.getSheetId(),
      name: sheet.getSheetName(),
    })),
    hasFormula(sheetId, { startRow, endRow, startColumn, endColumn }) {
      const cells = workbook.getSheetBySheetId(sheetId)!
      if ((endRow - startRow + 1) * (endColumn - startColumn + 1) > MOST_CELLS_TO_SEARCH)
        return true
      const addresses: string[] = []
      for (let row = startRow; row <= endRow; row++)
        for (let column = startColumn; column <= endColumn; column++)
          addresses.push(cells.getRange(row, column).getA1Notation())
      return Object.values(readCells(context!, addresses, sheetId)).some(({ formula }) => formula)
    },
  })
  if (reason) throw new Error(reason)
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

const INPUT = ['keydown', 'pointerdown', 'paste', 'cut', 'drop'] as const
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

async function undo(): Promise<{ undone: true }> {
  refuseWhileTyping()
  const steps = undoableSteps()
  if (steps.at(-1)?.by !== 'agent')
    throw new Error(steps.some(({ by }) => by) ? USER_EDITED_SINCE : NOTHING_OF_YOURS)
  await openWorkbook().univer.univerAPI.undo()
  return { undone: true }
}

async function visibleSelection(): Promise<unknown> {
  const { workbook, hidden } = openWorkbook()
  const selected = (await selection()) as { range?: string; values?: unknown[][] }
  if (!selected.values) return selected
  const sheetId = workbook.getActiveSheet().getSheetId()
  const { startRow, startColumn } = parseRange(selected.range!)
  const values = selected.values.map((cells, row) =>
    cells.map((value, column) => {
      const label = hidden.labelAt(sheetId, startRow + row, startColumn + column)
      return label === null ? value : placeholderSource(label)
    }),
  )
  return { ...selected, values }
}

export async function answerAgent(command: string, input: unknown): Promise<unknown> {
  if (command === 'undo') return undo()
  if (command === 'selection') return visibleSelection()
  refuseWhileTyping()
  return goTo(input)
}
