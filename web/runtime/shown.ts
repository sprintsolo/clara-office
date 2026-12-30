import type { EditorSettings } from '../embed/embed'

type Switch = 'showAutoSave' | 'showHideFromAi'

/** What the application leaves to the person. That is everything until it says otherwise. */
const shown: Record<Switch, boolean> = { showAutoSave: true, showHideFromAi: true }
const listeners = new Set<() => void>()
export const isShown = (name: Switch): boolean => shown[name]
export function onShownChange(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

function change(settings: Partial<EditorSettings>, to: boolean): void {
  for (const name of Object.keys(shown) as Switch[]) if (settings[name] === to) shown[name] = to
  document.documentElement.toggleAttribute('data-without-auto-save', !shown.showAutoSave)
  listeners.forEach((listener) => listener())
}
export const hideWhatIsTakenAway = (settings: Partial<EditorSettings>): void =>
  change(settings, false)
export const showWhatIsGivenBack = (settings: Partial<EditorSettings>): void =>
  change(settings, true)
