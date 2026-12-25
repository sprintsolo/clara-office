import * as original from '../../../apps/docs/src/renderer/shortcuts'
import { isKeptByBrowsers } from '../accelerator'

export * from '../../../apps/docs/src/renderer/shortcuts'

const withoutKeysKeptByBrowsers = (alternatives: string) =>
  alternatives
    .split(' / ')
    .filter((keys) => !isKeptByBrowsers(keys))
    .join(' / ')

export const shortcutKeys: typeof original.shortcutKeys = (...args) =>
  withoutKeysKeptByBrowsers(original.shortcutKeys(...args))
