export * from '../../../apps/docs/src/renderer/system-fonts'

const openWithoutAskingForFonts = async (): Promise<readonly string[]> => []
export { openWithoutAskingForFonts as loadSystemFontFamilies }
