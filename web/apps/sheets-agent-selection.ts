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
const shifted = (index: number, { at, by }: Shift) =>
  index < at ? index : Math.max(at, index + by)
const shiftRange = <R extends object>(range: R, shift: Shift): R => {
  const moved = { ...range } as Record<string, number>
  for (const edge of [`start${shift.axis}`, `end${shift.axis}`, `actual${shift.axis}`])
    if (Number.isFinite(moved[edge])) moved[edge] = shifted(moved[edge]!, shift)
  return moved as R
}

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
    if (!workbook?.getSheetBySheetId(where.subUnitId)) return
    const moved = selections.map(({ range, primary, style }) => ({
      range: shifts.reduce(shiftRange, range),
      primary: primary && shifts.reduce(shiftRange, primary),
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
