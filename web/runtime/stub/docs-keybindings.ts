import * as original from '../../../apps/docs/src/renderer/keybindings'
import { isKeptByBrowsers } from '../accelerator'

export * from '../../../apps/docs/src/renderer/keybindings'

export const effectiveChords: typeof original.effectiveChords = (...args) =>
  original
    .effectiveChords(...args)
    .filter((chord) => !isKeptByBrowsers(original.formatChord(chord)))
