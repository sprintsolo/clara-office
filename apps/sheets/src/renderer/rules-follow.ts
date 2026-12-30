/// Modified by clara-office: this file is not in GenOffice.
import type { IMutationInfo, IRange, IUndoRedoItem } from '@univerjs/core'
import {
  shiftFormatArea,
  type CellArea,
  type RulesTakeIn,
  type StructuralOp,
} from '@genoffice/xlsx-gateway/gateway/xlsx-structure'
import { CF_MUTATIONS } from './app-constants'

/// Conditional formats that follow the rows and columns that a command moves. The save moves
/// those in the file in the same way, so they are not edited.
type RuleParams = {
  cfId?: string
  rule?: { cfId?: string; ranges?: IRange[] }
  followsLines?: true
}

const ofRules = (mutations: readonly IMutationInfo[]): RuleParams[] =>
  mutations.filter(({ id }) => CF_MUTATIONS.has(id)).map(({ params }) => params as RuleParams)

/// Stays with the undo step, also when a save carries it into the next workbook. The name of
/// the command does not: a redo writes its own into the mutations.
export function markFollowing(params: object): void {
  Object.assign(params, { followsLines: true } satisfies RuleParams)
}

/// Whether a step changes rules in no other way, unlike a paste that adds rows.
export function onlyMovesRules(step: IUndoRedoItem): boolean {
  return ofRules(step.redoMutations).every(({ followsLines }) => followsLines)
}

export function changesOfRules(mutations: readonly IMutationInfo[]): ReadonlySet<object> {
  return new Set(ofRules(mutations))
}

const cellsOf = (area: CellArea): string =>
  [area.startRow, area.endRow, area.startColumn, area.endColumn].map(Number).join()

/// The undo of a deletion that is saved already is an insert into the file. It makes the rules
/// as large as before if none was deleted, and all that the deletion cut short lost their
/// first lines, or all their last ones. Null if not, or how the insert has to be made. It
/// must not grow a rule that the deletion left alone: `now` has the cells of all rules.
export function howToGrowBack(
  step: IUndoRedoItem,
  insert: Extract<StructuralOp, { index: number }>,
  now: readonly CellArea[],
): { rulesTakeIn: RulesTakeIn } | null {
  if (!onlyMovesRules(step)) return null
  const { index, count } = insert
  const kind = insert.kind === 'insert-cols' ? 'remove-cols' : 'remove-rows'
  type Way = { rulesTakeIn: RulesTakeIn }
  const afterInsert = (area: CellArea, way: Way) => {
    const back = shiftFormatArea(area, { ...insert, ...way })
    return back && cellsOf(back)
  }
  const before = ofRules(step.undoMutations).flatMap(({ rule }) => rule?.ranges ?? [])
  const left = before.map((area) => shiftFormatArea(area, { kind, index, count }))
  const none: Way = { rulesTakeIn: 'none' }
  const takenIn = (areas: readonly (CellArea | null)[], way: Way) =>
    areas.filter((area) => area && afterInsert(area, way) !== afterInsert(area, none)).length
  const ways: Way[] = [none, { rulesTakeIn: 'first' }, { rulesTakeIn: 'last' }]
  return (
    ways.find(
      (way) =>
        before.every((area, at) => left[at] && afterInsert(left[at], way) === cellsOf(area)) &&
        takenIn(now, way) <= takenIn(left, way),
    ) ?? null
  )
}

const fromFile = new Set<string>()

export function noteRuleFromFile(id: string): void {
  fromFile.add(id)
}

export function isRuleFromFile(id: string | undefined): boolean {
  return id !== undefined && fromFile.has(id)
}
