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

const cellsOf = (areas: readonly (CellArea | null)[]): string =>
  areas
    .map((area) =>
      area
        ? [area.startRow, area.endRow, area.startColumn, area.endColumn].map(Number).join()
        : 'gone',
    )
    .sort()
    .join(' ')

/// The undo of a deletion that is saved already is an insert into the file. It makes the rules
/// as large as before if none was deleted, and all that the deletion cut short lost their
/// first lines, or all their last ones. Null if not, or how the insert has to be made.
export function howToGrowBack(
  step: IUndoRedoItem,
  insert: Extract<StructuralOp, { index: number }>,
): { rulesTakeIn?: RulesTakeIn } | null {
  if (!onlyMovesRules(step)) return null
  const rangesOf = (mutations: readonly IMutationInfo[]) =>
    new Map(ofRules(mutations).map(({ cfId, rule }) => [rule?.cfId ?? cfId, rule?.ranges]))
  const cut = rangesOf(step.redoMutations)
  const whole = [...rangesOf(step.undoMutations)]
  if (whole.length !== cut.size) return null
  const ways = [{}, { rulesTakeIn: 'first' }, { rulesTakeIn: 'last' }] as const
  return (
    ways.find((way) =>
      whole.every(([id, ranges]) => {
        const left = cut.get(id)
        return (
          ranges !== undefined &&
          left !== undefined &&
          cellsOf(ranges) ===
            cellsOf(left.map((area) => shiftFormatArea(area, { ...insert, ...way })))
        )
      }),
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
