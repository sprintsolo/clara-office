import {
  ICommandService,
  IUniverInstanceService,
  type ICommandInfo,
  type Injector,
  type IRange,
  type Workbook,
} from '@univerjs/core'
import {
  CopySheetCommand,
  InsertSheetMutation,
  SetSelectionsOperation,
  SetWorksheetActiveOperation,
  SheetsSelectionsService,
} from '@univerjs/sheets'

type Selections = ReturnType<SheetsSelectionsService['getCurrentSelections']>
type Shift = { axis: 'Row' | 'Column'; at: number; by: number }
interface Place {
  where: { unitId: string; subUnitId: string }
  selections: Selections
  shifts: Shift[]
}

/** After these commands Univer selects what they have changed. */
const TAKE_THE_SELECTION = [
  'sheet.command.insert-col-by-range',
  'sheet.command.insert-row-by-range',
  'sheet.command.insert-sheet',
  'sheet.command.remove-col-by-range',
  'sheet.command.remove-row-by-range',
  'sheet.command.set-col-hidden',
  'sheet.command.set-col-visible-on-cols',
  'sheet.command.set-rows-hidden',
  'sheet.command.set-specific-rows-visible',
  'sheet.command.set-worksheet-show',
  'univer.command.undo',
]

function shiftOf({ id, params }: ICommandInfo): (Shift & { sheetId: string }) | undefined {
  const kind = /^sheet\.mutation\.(insert|remove)-(row|col)s?$/.exec(id)
  if (!kind) return undefined
  const { range, subUnitId } = params as { range: IRange; subUnitId: string }
  const axis = kind[2] === 'row' ? 'Row' : 'Column'
  const count = range[`end${axis}`] - range[`start${axis}`] + 1
  return {
    sheetId: subUnitId,
    axis,
    at: range[`start${axis}`],
    by: kind[1] === 'insert' ? count : -count,
  }
}
const placeAfter = (index: number, { at, by }: Shift) =>
  index < at ? index : Math.max(at, index + by)
const isDeleted = (index: number, { at, by }: Shift) => index >= at && index < at - by
function shiftRange<R extends object>(range: R, shift: Shift): R {
  const moved = { ...range } as Record<string, number>
  const [start, end, actual] = [`start${shift.axis}`, `end${shift.axis}`, `actual${shift.axis}`]
  if (!Number.isFinite(moved[start]) || !Number.isFinite(moved[end])) return range
  const endsInDeleted = isDeleted(moved[end]!, shift)
  moved[start] = placeAfter(moved[start]!, shift)
  moved[end] = Math.max(
    moved[start]!,
    endsInDeleted ? shift.at - 1 : placeAfter(moved[end]!, shift),
  )
  if (actual in moved) moved[actual] = placeAfter(moved[actual]!, shift)
  return moved as R
}

const keepWithin = <R extends object>(range: R, last: Record<Shift['axis'], number>): R =>
  Object.fromEntries(
    Object.entries(range).map(([edge, index]) => {
      const axis = /^(?:start|end|actual)(Row|Column)$/.exec(edge)?.[1] as Shift['axis'] | undefined
      return [edge, axis && Number.isFinite(index) ? Math.min(index as number, last[axis]) : index]
    }),
  ) as R

/** What the user types next goes where the selection is, so a change by an agent must not move it. */
export async function keepingTheSelection<T>(
  injector: Injector,
  change: () => Promise<T>,
): Promise<T> {
  const commands = injector.get(ICommandService)
  const service = injector.get(SheetsSelectionsService)
  const newSheets = new Set<string>()
  let commandThatTakesIt: string | undefined
  /** GenOffice names the copy as the active sheet, so that one has to stay active until the change is done. */
  let isSheetCopied = false
  let place: Place | undefined

  function bringBack({ where, selections, shifts }: Place): void {
    const workbook = injector.get(IUniverInstanceService).getUnit<Workbook>(where.unitId)
    const sheet = workbook?.getSheetBySheetId(where.subUnitId)
    if (!sheet || sheet.isSheetHidden()) return
    const last = { Row: sheet.getRowCount() - 1, Column: sheet.getColumnCount() - 1 }
    const move = <R extends object>(range: R) => keepWithin(shifts.reduce(shiftRange, range), last)
    const moved = selections.map(({ range, primary, style }) => ({
      range: move(range),
      primary: primary && move(primary),
      style,
    }))
    commands.syncExecuteCommand(SetWorksheetActiveOperation.id, where)
    commands.syncExecuteCommand(SetSelectionsOperation.id, { ...where, selections: moved })
  }
  const before = commands.beforeCommandExecuted(({ id }) => {
    const current = service.currentSelectionParam
    if (commandThatTakesIt || isSheetCopied || !current) return
    if (id === CopySheetCommand.id) isSheetCopied = true
    else if (TAKE_THE_SELECTION.includes(id)) commandThatTakesIt = id
    else return
    place = {
      where: { unitId: current.unitId, subUnitId: current.sheetId },
      selections: service.getCurrentSelections(),
      shifts: [],
    }
  })
  const after = commands.onCommandExecuted((command) => {
    const { id, params } = command
    if (!place) return
    if (id === InsertSheetMutation.id) newSheets.add((params as { sheet: { id: string } }).sheet.id)
    const shift = shiftOf(command)
    if (shift?.sheetId === place.where.subUnitId) place.shifts.push(shift)
    const showsNewSheet =
      id === SetWorksheetActiveOperation.id && newSheets.has((params as Place['where']).subUnitId)
    if (isSheetCopied || (id !== commandThatTakesIt && (commandThatTakesIt || !showsNewSheet)))
      return
    commandThatTakesIt = undefined
    bringBack(place)
  })
  try {
    return await change()
  } finally {
    before.dispose()
    after.dispose()
    if (isSheetCopied && place) bringBack(place)
  }
}
