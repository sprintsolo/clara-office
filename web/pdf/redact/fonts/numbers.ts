export type Numbers = ReadonlyMap<number, number>

export const asTheyAre = (numbers: Iterable<number>): Numbers =>
  new Map(Array.from(numbers, (number) => [number, number]))

export const byNewNumber = (numbers: Numbers): [old: number, now: number][] =>
  [...numbers].sort(([, a], [, b]) => a - b)

export type Numbered = { number: number; letter: string }
type Used = Numbered & { use: number }

function byNumber(inOrderOfUse: readonly Numbered[]): Used[] {
  const firstUse = new Map<number, Used>()
  for (const each of inOrderOfUse)
    if (!firstUse.has(each.number)) firstUse.set(each.number, { ...each, use: firstUse.size })
  return [...firstUse.values()].sort((a, b) => a.number - b.number)
}

const MOST = 0.75
function shareOfNeighbors(all: readonly Used[], isSo: (one: Used, next: Used) => boolean): number {
  const pairs = all.slice(1).map((next, index) => [all[index]!, next] as const)
  return pairs.filter(([one, next]) => isSo(one, next)).length / Math.max(1, pairs.length)
}
const [FORWARDS, BACKWARDS] = [1, -1]
const areByUse = (ordered: readonly Used[]) =>
  [FORWARDS, BACKWARDS].some(
    (way) => shareOfNeighbors(ordered, (one, next) => way * (next.use - one.use) > 0) >= MOST,
  )

export function mayTellOfText(numbered: readonly Numbered[]): boolean {
  const ordered = byNumber(numbered)
  const known = ordered.filter(({ letter }) => letter)
  const rising = shareOfNeighbors(known, (one, next) => next.letter > one.letter)
  if (known.length < 2) return areByUse(ordered)
  const isAlphabetical = rising === 1 && known.length === ordered.length
  return !isAlphabetical && (rising < MOST || areByUse(ordered))
}

const FEW = 4
export function followText(numbered: readonly Numbered[]): boolean {
  const ordered = byNumber(numbered)
  if (ordered.length <= FEW) return false
  const places = ordered.at(-1)!.number - ordered[0]!.number + 1
  const hasFewGaps = ordered.length / places >= MOST
  return hasFewGaps && areByUse(ordered)
}

export const followUse = (inOrderOfUse: readonly number[]): boolean =>
  areByUse(byNumber(inOrderOfUse.map((number) => ({ number, letter: '' }))))
