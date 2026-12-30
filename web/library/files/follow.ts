import type { Change } from './contract'
import { WrongPlace, type NameOf } from './editing'
import { written } from './rules'

export type Entry = { removedBy?: number }
export type Line = { first: Entry[]; now: Entry[] }

export const line = (length: number): Line => {
  const first = Array.from({ length }, (): Entry => ({}))
  return { first, now: [...first] }
}

export const copyOfLine = ({ first, now }: Line): Line => {
  const copies = new Map<Entry, Entry>()
  const copy = (entry: Entry) => {
    if (!copies.has(entry)) copies.set(entry, { ...entry })
    return copies.get(entry)!
  }
  return { first: first.map(copy), now: now.map(copy) }
}

export function removeFrom({ now }: Line, at: number, count: number, by: number): Entry[] {
  const gone = now.splice(at, count)
  for (const entry of gone) entry.removedBy = by
  return gone
}

export function insertInto({ now }: Line, at: number, count: number): Entry[] {
  const made = Array.from({ length: count }, (): Entry => ({}))
  now.splice(at, 0, ...made)
  return made
}

export function lineOf(
  table: Readonly<Record<'rows' | 'cols', Line>> | undefined,
  when: keyof Line,
  row?: Entry,
  col?: Entry,
): { row?: number; col?: number } | undefined {
  const at = {
    ...(row && { row: table!.rows[when].indexOf(row) }),
    ...(col && { col: table!.cols[when].indexOf(col) }),
  }
  return at.row === -1 || at.col === -1 ? undefined : at
}

export const takenAway = (
  nameOf: NameOf,
  index: number,
  by: number,
  did = 'took away',
  more = '',
) => new WrongPlace(`${nameOf(index)} points at a place that ${nameOf(by)} ${did}.${more}`, by)

export function entryNow(
  { first, now }: Line,
  value: unknown,
  made: Entry | undefined,
  what: string,
  index: number,
  nameOf: NameOf,
): number {
  const entry = made ?? first[value as number]
  if (!entry)
    throw new WrongPlace(
      `There is no ${what} ${written(value)}. There are ${first.length}, from 0.`,
    )
  if (entry.removedBy !== undefined) throw takenAway(nameOf, index, entry.removedBy)
  return now.indexOf(entry)
}

export const createdName = (value: unknown) =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as { created?: unknown }).created
    : undefined

export class Names<Named extends { is: string }> {
  private readonly named = new Map<string, Named>()

  kindOf = (name: unknown): Named['is'] | undefined => this.named.get(name as string)?.is

  find<K extends Named['is']>(
    value: unknown,
    is: K,
    beside?: string,
  ): Extract<Named, { is: K }> | undefined {
    const name = createdName(value)
    if (name === undefined) return
    const found = typeof name === 'string' ? this.named.get(name) : undefined
    if (!found) throw new WrongPlace(`No edit before this one makes ${written(name)}.`)
    if (found.is !== is)
      throw new WrongPlace(`${written(name)} is not the name of a place of this kind (${is}).`)
    const [other] = Object.keys(value as object).filter(
      (key) => key !== 'created' && key !== beside,
    )
    if (other !== undefined && is !== 'document')
      throw new WrongPlace(
        `${written(name)} names one place, not a whole file, and takes no "${other}" beside it.`,
      )
    return found as Extract<Named, { is: K }>
  }

  give(name: string, all: readonly Named[], is: string | undefined): void {
    if (this.named.has(name))
      throw new WrongPlace(`Two edits of the list make ${written(name)}. A name has one meaning.`)
    const [made, another] = all.filter((each) => each.is === is)
    if (!made || another)
      throw new WrongPlace(`"as" names one thing, and this edit made ${made ? 'several' : 'none'}.`)
    this.named.set(name, made)
  }
}

export function longestCommon(
  before: readonly string[],
  after: readonly string[],
): [number, number][] {
  const lengths = Array.from({ length: before.length + 1 }, () =>
    new Array<number>(after.length + 1).fill(0),
  )
  for (let a = before.length - 1; a >= 0; a--)
    for (let b = after.length - 1; b >= 0; b--)
      lengths[a]![b] =
        before[a] === after[b]
          ? lengths[a + 1]![b + 1]! + 1
          : Math.max(lengths[a + 1]![b]!, lengths[a]![b + 1]!)
  const found: [number, number][] = []
  for (let a = 0, b = 0; a < before.length && b < after.length;) {
    if (before[a] === after[b]) found.push([a++, b++])
    else if (lengths[a + 1]![b]! >= lengths[a]![b + 1]!) a++
    else b++
  }
  return found
}

export function inOrder(changes: readonly Change[]): Change[] {
  const once = new Map(
    changes
      .filter(({ before, after }) => before || after)
      .map((change) => [written(change), change]),
  )
  return [...once.values()].sort((a, b) => (a.edit ?? Infinity) - (b.edit ?? Infinity) || 0)
}

export function onlyEdit(
  by: readonly number[],
  nameOf: NameOf,
): { edit: number | null; names: string } {
  const [edit = null] = by.length === 1 ? by : []
  return { edit, names: by.length > 1 ? ` The edits there: ${by.map(nameOf).join(', ')}.` : '' }
}
