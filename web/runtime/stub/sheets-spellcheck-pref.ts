export {
  SPELLCHECK_KEY,
  SPELL_DICTIONARY_KEY,
  spellcheckEnabled,
  storeSpellcheckEnabled,
  type StringStorage,
} from '../../../apps/sheets/src/renderer/spellcheck-pref'
import { getLearnedWords, updateSpellWord } from '../spell'

export function loadLearnedWords(): string[] {
  return getLearnedWords()
}

export function saveLearnedWords(words: readonly string[]): void {
  const existing = new Set(getLearnedWords().map((word) => word.toLowerCase()))
  for (const word of words) {
    const trimmed = word.trim()
    if (!trimmed || existing.has(trimmed.toLowerCase())) continue
    updateSpellWord(trimmed, true, true)
    existing.add(trimmed.toLowerCase())
  }
}
