export * from '../../../apps/docs/src/renderer/system-fonts'

/**
 * GenOffice fills the font list ahead of time when it opens a document. After a click a browser
 * would ask the user for permission there, so only opening the list asks.
 */
export const loadSystemFontFamilies = async (): Promise<readonly string[]> => []
