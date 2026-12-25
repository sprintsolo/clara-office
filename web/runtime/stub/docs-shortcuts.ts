import * as original from '../../../apps/docs/src/renderer/shortcuts'
import { isKeptByBrowsers } from '../accelerator'

export * from '../../../apps/docs/src/renderer/shortcuts'

/** The shortcut sheet leaves out a row that has no key. */
export const shortcutKeys: typeof original.shortcutKeys = (...args) =>
  original
    .shortcutKeys(...args)
    .split(' / ')
    .filter((keys) => !isKeptByBrowsers(keys))
    .join(' / ')
