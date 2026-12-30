export type Holdings<Kind extends string> = Partial<Record<Kind, number>>
type Amounts<Kind extends string> = [Kind, number][]

export function countIn<Kind extends string>(
  xml: string,
  patterns: Readonly<Record<Kind, RegExp>>,
): Holdings<Kind> {
  const found: Holdings<Kind> = {}
  for (const [kind, pattern] of Object.entries(patterns) as [Kind, RegExp][]) {
    const amount = xml.match(pattern)?.length
    if (amount) found[kind] = amount
  }
  return found
}

export function sumOf<Kind extends string>(all: readonly Holdings<Kind>[]): Holdings<Kind> {
  const sum: Holdings<Kind> = {}
  for (const each of all)
    for (const [kind, amount] of Object.entries(each) as Amounts<Kind>)
      sum[kind] = (sum[kind] ?? 0) + amount
  return sum
}

export function withoutLost<Kind extends string>(
  all: Holdings<Kind>,
  before: Holdings<Kind>,
  after: Holdings<Kind>,
): Holdings<Kind> {
  return Object.fromEntries(
    (Object.entries(all) as Amounts<Kind>).map(([kind, amount]) => [
      kind,
      amount - Math.max(0, (before[kind] ?? 0) - (after[kind] ?? 0)),
    ]),
  ) as Holdings<Kind>
}

export const shortOf = <Kind extends string>(
  before: Holdings<Kind>,
  after: Holdings<Kind>,
): Kind | undefined =>
  (Object.keys(before) as Kind[]).find((kind) => (after[kind] ?? 0) < before[kind]!)
