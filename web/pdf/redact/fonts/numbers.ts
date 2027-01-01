/** The new number of each old one that is kept. */
export type Numbers = ReadonlyMap<number, number>

export const asTheyAre = (numbers: Iterable<number>): Numbers =>
  new Map(Array.from(numbers, (number) => [number, number]))

export const byNewNumber = (numbers: Numbers): [old: number, now: number][] =>
  [...numbers].sort(([, a], [, b]) => a - b)

export type Numbered = { number: number; letter: string }

const MOST = 0.75
/**
 * Takes the letters in the order in which the text first uses them. Numbers that rise with the letters of the alphabet say
 * nothing of a text. Programs that number letters as they come do it forwards or backwards.
 */
export function mayTellOfText(numbered: readonly Numbered[]): boolean {
  const firstUse = new Map<number, { use: number; letter: string }>()
  for (const { number, letter } of numbered)
    if (!firstUse.has(number)) firstUse.set(number, { use: firstUse.size, letter })
  const ordered = [...firstUse].sort(([a], [b]) => a - b).map(([, each]) => each)
  const pairs = ordered.slice(1).map((each, index) => [ordered[index]!, each] as const)
  const shareOf = (isSo: (pair: (typeof pairs)[number]) => boolean) =>
    pairs.filter(isSo).length / pairs.length
  const rising = shareOf(([one, next]) => next.use > one.use)
  const byLetter = shareOf(([one, next]) => next.letter > one.letter)
  return pairs.length > 0 && (rising >= MOST || rising <= 1 - MOST || byLetter < MOST)
}
