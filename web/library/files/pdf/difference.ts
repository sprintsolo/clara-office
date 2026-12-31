import type { Place } from '../contract'
import type { Problem } from '../editing'

export class Difference extends Error {
  constructor(readonly problem: Problem) {
    super(problem.reason)
  }
}

export const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
export const differ = (reason: string, edit: number | null, ...places: Place[]): never => {
  throw new Difference({ reason, edit, places })
}
export const onlyEditOf = (expected: readonly { edit: number }[]) =>
  expected.length === 1 ? expected[0]!.edit : null
