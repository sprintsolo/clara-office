let recognizeAgain = () => {}
let isSaving = false
let wasSavedMeanwhile = false

export function goOnWith(recognize: () => void, isSavingNow: boolean): void {
  recognizeAgain = recognize
  isSaving = isSavingNow
  wasSavedMeanwhile ||= isSavingNow
}

export const passBegins = () => void (wasSavedMeanwhile = isSaving)
export const isSaveUnderWay = () => isSaving
export const wasSavedDuringPass = () => wasSavedMeanwhile
export const goOn = () => void setTimeout(() => recognizeAgain())
