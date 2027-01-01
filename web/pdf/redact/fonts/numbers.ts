/** The new number of each old one that is kept. */
export type Numbers = ReadonlyMap<number, number>

export const asTheyAre = (numbers: Iterable<number>): Numbers =>
  new Map(Array.from(numbers, (number) => [number, number]))

export const byNewNumber = (numbers: Numbers): [old: number, now: number][] =>
  [...numbers].sort(([, a], [, b]) => a - b)

export type Numbered = { number: number; letter: string }
type Used = Numbered & { use: number }

/** Takes the letters in the order in which the text uses them. */
function byNumber(numbered: readonly Numbered[]): Used[] {
  const firstUse = new Map<number, Used>()
  for (const each of numbered)
    if (!firstUse.has(each.number)) firstUse.set(each.number, { ...each, use: firstUse.size })
  return [...firstUse.values()].sort((a, b) => a.number - b.number)
}

const MOST = 0.75
function shareOfNeighbors(all: readonly Used[], isSo: (one: Used, next: Used) => boolean): number {
  const pairs = all.slice(1).map((next, index) => [all[index]!, next] as const)
  return pairs.filter(([one, next]) => isSo(one, next)).length / Math.max(1, pairs.length)
}
/** Programs that number letters as they come do it forwards or backwards. */
const areByUse = (ordered: readonly Used[]) =>
  [1, -1].some(
    (way) => shareOfNeighbors(ordered, (one, next) => way * (next.use - one.use) > 0) >= MOST,
  )

/** Numbers that rise with the letters of the alphabet say nothing of a text. */
export function mayTellOfText(numbered: readonly Numbered[]): boolean {
  const ordered = byNumber(numbered)
  const known = ordered.filter(({ letter }) => letter)
  const rising = shareOfNeighbors(known, (one, next) => next.letter > one.letter)
  if (known.length < 2) return areByUse(ordered)
  return (rising < 1 || known.length < ordered.length) && (rising < MOST || areByUse(ordered))
}

const FEW = 4
/** What is left to see where nobody can say the letters. Programs that number them as they come leave no number out. */
export function followText(numbered: readonly Numbered[]): boolean {
  const ordered = byNumber(numbered)
  if (ordered.length <= FEW) return false
  const places = ordered.at(-1)!.number - ordered[0]!.number + 1
  return ordered.length / places >= MOST && areByUse(ordered)
}

/** Takes the numbers in the order in which the text uses their letters. */
export const followUse = (numbers: readonly number[]): boolean =>
  areByUse(byNumber(numbers.map((number) => ({ number, letter: '' }))))
