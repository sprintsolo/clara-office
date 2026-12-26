export {
  collectWorkbookTextCells,
  indexOfWordOf,
  isWhiteListed,
  MAX_CELLS_PER_RUN,
  MAX_SUGGESTIONS,
  replaceInRichDoc,
  replaceSuggestion,
  type RichDoc,
  type SpellCellRef,
  type SpellEngine,
  type SpellFinding,
  type SpellSnapshot,
  type SpellSnapshotCell,
  type SpellSnapshotSheet,
} from '../../../apps/sheets/src/renderer/spell-check'
import {
  isWhiteListed,
  MAX_SUGGESTIONS,
  type SpellCellRef,
  type SpellEngine,
  type SpellFinding,
} from '../../../apps/sheets/src/renderer/spell-check'

const WORD = /\p{L}[\p{L}\p{M}'’-]*/gu
const STARTS_HANGUL = /^\p{Script=Hangul}/u
const DIGIT = /\d/
const MAX_WORD_CHARS = 64

export function tokenizeCellText(text: string): string[] {
  const seen = new Set<string>()
  const words: string[] = []
  for (const match of text.matchAll(WORD)) {
    const raw = match[0]
    if (raw.length < 2 || raw.length > MAX_WORD_CHARS) continue
    if (STARTS_HANGUL.test(raw) && DIGIT.test(text.charAt(match.index - 1))) continue
    const key = raw.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    words.push(raw)
  }
  return words
}

export function runSheetSpellCheck(
  cells: readonly SpellCellRef[],
  engine: SpellEngine,
  learnedWords: ReadonlySet<string>,
  ignoredWords: ReadonlySet<string>,
): SpellFinding[] {
  const verdicts = new Map<string, string[] | null>()
  const findings: SpellFinding[] = []
  for (const cell of cells) {
    for (const word of tokenizeCellText(cell.text)) {
      if (isWhiteListed(word, learnedWords, ignoredWords)) continue
      let cached = verdicts.get(word)
      if (cached === undefined) {
        if (!engine.isWordMisspelled(word)) {
          verdicts.set(word, null)
          continue
        }
        const seen = new Set<string>([word])
        const suggestions: string[] = []
        for (const item of engine.getWordSuggestions(word)) {
          if (item.length === 0 || seen.has(item)) continue
          seen.add(item)
          suggestions.push(item)
          if (suggestions.length >= MAX_SUGGESTIONS) break
        }
        cached = suggestions
        verdicts.set(word, cached)
      }
      if (cached === null) continue
      findings.push({ cell, word, suggestions: cached })
    }
  }
  return findings
}
