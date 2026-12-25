import { registerCellFontAliases as registerAliases } from '../../../apps/sheets/src/renderer/cell-font-fallback'
import { declareFontsOfOtherNames } from '../../apps/second-names'

export * from '../../../apps/sheets/src/renderer/cell-font-fallback'

export const registerCellFontAliases = (families: Iterable<string>): Promise<unknown> => {
  const names = [...families]
  return Promise.all([registerAliases(names), declareFontsOfOtherNames(names).catch(console.error)])
}
