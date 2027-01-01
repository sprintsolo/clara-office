import { withoutEscapes } from './escapes'
import { fold, isHangul, isIdeographic, isNumber } from './folded'
import type { Range } from './text-ranges'

export type Pattern = {
  letters: string
  edges: 'either' | { start: boolean; end: boolean }
  canBeInLogin?: boolean
  needsCapital?: true
}

export const MASK = '■■■'
const TELLS_BY_ITSELF = 8

const isWithoutAlphabet = (letters: string) => isHangul(letters) || isIdeographic(letters)

export function wordOf(letters: string): Pattern {
  if (isHangul(letters) && letters.length === 2) return { letters, edges: 'either' }
  const isPart = !isWithoutAlphabet(letters)
  const edges = { start: isPart, end: isPart }
  return { letters, edges, canBeInLogin: isPart && !isNumber(letters) }
}

export function phraseOf(letters: string): Pattern {
  const needsEdge = (letter: string) =>
    isNumber(letter) ||
    letters.length === 2 ||
    (letters.length < TELLS_BY_ITSELF && !isWithoutAlphabet(letter))
  return { letters, edges: { start: needsEdge(letters[0]!), end: needsEdge(letters.at(-1)!) } }
}

function standsRight({ letters, edges }: Pattern, isEdge: readonly boolean[], at: number): boolean {
  const [starts, ends] = [isEdge[at]!, isEdge[at + letters.length]!]
  if (edges === 'either') return starts || ends
  return (starts || !edges.start) && (ends || !edges.end)
}

const [FEWEST_IN_LOGIN, FEWEST_IN_PATH, MOST_IN_LOGIN] = [3, 5, 100]
const BEFORE = /[^\s"'<>(),;]*$/
const BEHIND = /^[^\s"'<>(),;]*/
const OF_PATHS = /[\\/_=]|\p{L}\.\p{L}/u

function isInLogin({ letters, canBeInLogin }: Pattern, text: string, { start, end }: Range) {
  if (!canBeInLogin || letters.length < FEWEST_IN_LOGIN) return false
  const [before] = BEFORE.exec(text.slice(Math.max(0, start - MOST_IN_LOGIN), start))!
  const [behind] = BEHIND.exec(text.slice(end, end + MOST_IN_LOGIN))!
  const whole = before + text.slice(start, end) + behind
  if (whole.includes('@') || (whole === text.trim() && whole === whole.toLowerCase())) return true
  return letters.length >= FEWEST_IN_PATH && OF_PATHS.test(whole)
}

function joined(ranges: readonly Range[]): Range[] {
  const all: Range[] = []
  for (const { start, end } of [...ranges].sort((a, b) => a.start - b.start || b.end - a.end)) {
    const last = all.at(-1)
    if (last && start < last.end) last.end = Math.max(last.end, end)
    else all.push({ start, end })
  }
  return all
}

const START = 2
const CAPITAL = /^\p{Lu}/u

export class Finder {
  readonly #byStart = new Map<string, Pattern[]>()

  constructor(patterns: readonly Pattern[]) {
    const seen = new Set<string>()
    for (const pattern of patterns) {
      const key = JSON.stringify(pattern)
      if (pattern.letters.length < START || seen.has(key)) continue
      seen.add(key)
      const start = pattern.letters.slice(0, START)
      const alike = this.#byStart.get(start)
      if (alike) alike.push(pattern)
      else this.#byStart.set(start, [pattern])
    }
  }

  get wanted(): string[] {
    return [...this.#byStart.values()].flat().map(({ letters }) => letters)
  }

  #findIn(text: string): Range[] {
    const { letters, from, to, isEdge } = fold(text)
    const found: Range[] = []
    for (let at = 0; at + START <= letters.length; at++)
      for (const pattern of this.#byStart.get(letters.slice(at, at + START)) ?? []) {
        if (!letters.startsWith(pattern.letters, at)) continue
        const next = at + pattern.letters.length
        const range = { start: from[at]!, end: to[next - 1]! }
        if (pattern.needsCapital && !CAPITAL.test(text.slice(range.start, range.end))) continue
        const hasEdge = isEdge[at] || isEdge[next]
        if (standsRight(pattern, isEdge, at) || (hasEdge && isInLogin(pattern, text, range)))
          found.push(range)
      }
    return found
  }

  find(text: string): Range[] {
    if (!this.#byStart.size) return []
    const found = this.#findIn(text)
    const decoded = withoutEscapes(text)
    if (decoded && decoded.text !== text)
      for (const { start, end } of this.find(decoded.text))
        found.push({ start: decoded.from[start]!, end: decoded.to[end - 1]! })
    return joined(found)
  }

  isIn(text: string): boolean {
    return this.find(text).length > 0
  }

  masked(text: string): string {
    let masked = text
    for (let found = this.find(text); found.length; found = this.find(masked))
      for (const { start, end } of found.reverse())
        masked = masked.slice(0, start) + MASK + masked.slice(end)
    return masked
  }
}
