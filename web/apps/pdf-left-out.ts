import type { LostPart } from '../pdf/compose'
import { ipcRenderer } from '../runtime/electron-renderer'
import { PARTS_LEFT_OUT, SHOW_ANOTHER_PDF } from '../runtime/pdf-channels'
import { PAGE_EDIT_LABELS } from './pdf-page-edit-labels'

type Language = keyof typeof PAGE_EDIT_LABELS

let unread: readonly LostPart[] = []
let latest: readonly LostPart[] = []
const listeners = new Set<() => void>()
function change(next: readonly LostPart[]): void {
  unread = next
  listeners.forEach((listener) => listener())
}
export const partsLeftOut = (): readonly LostPart[] => unread
export const forgetPartsLeftOut = (): void => change([])
export function onPartsLeftOut(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** The parts are empty when the file is again as it was before an edit. */
ipcRenderer.on(PARTS_LEFT_OUT, (_event: unknown, parts: readonly LostPart[]) => {
  latest = [...new Set([...latest, ...parts])]
  change(parts.length ? [...new Set([...unread, ...parts])] : [])
})
ipcRenderer.on(SHOW_ANOTHER_PDF, forgetPartsLeftOut)

export function sentenceOf(parts: readonly LostPart[], language: Language): string {
  const { leftOut, parts: names } = PAGE_EDIT_LABELS[language]
  const list = new Intl.ListFormat(language).format(parts.map((part) => names[part]))
  return leftOut.replace('{parts}', list)
}

export const startHearingPartsLeftOut = (): void => void (latest = [])
export const toldOfPartsLeftOut = (): string => (latest.length ? sentenceOf(latest, 'en') : '')
