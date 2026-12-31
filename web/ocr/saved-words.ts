let areKept = false
let wereFound = false

export function keepSavedWords(isWanted: boolean): void {
  areKept = isWanted
  wereFound = false
}

export const hadSavedWords = (): boolean => wereFound

export function areSavedWordsReadAgain(): boolean {
  wereFound = true
  return !areKept
}
