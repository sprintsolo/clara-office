type Read = Record<string, unknown>
export type Comparing = {
  same(edited: unknown, saved: unknown, at: string, of: Read): boolean
  isNotInFile(edited: Read, saved: Read, key: string): boolean
  settled?(value: unknown, at: string): unknown
}

const shown = (value: unknown) => JSON.stringify(value)?.slice(0, 80)

export function differenceBy({ same, isNotInFile, settled = (value) => value }: Comparing) {
  return function difference(
    before: unknown,
    after: unknown,
    at: string,
    of: Read = {},
  ): string | undefined {
    if (before === undefined || same(before, after, at, of)) return
    if (before === false && after === undefined) return
    if (typeof before !== 'object' || typeof after !== 'object' || !before || !after)
      return `${at} is ${shown(after)}, and was ${shown(before)} after the edits`
    const [edited, saved] = [settled(before, at), settled(after, at)] as [Read, Read]
    if (Array.isArray(edited) && edited.length !== (saved as unknown as unknown[]).length)
      return `${at} has ${(saved as unknown as unknown[]).length} items, and had ${edited.length} after the edits`
    for (const [key, value] of Object.entries(edited)) {
      if (isNotInFile(edited, saved, key)) continue
      const found = difference(value, saved[key], at ? `${at}.${key}` : key, edited)
      if (found) return found
    }
  }
}
