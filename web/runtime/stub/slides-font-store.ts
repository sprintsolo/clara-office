/** Online font downloads are off in the browser build. */
export const initFontStore = (): void => {}
export const listFontCatalog = (): never[] => []
export const missingCatalogFonts = (): never[] => []
export const installLocalFontFiles = (): string[] => []
export const downloadFontFamily = async (): Promise<void> => {
  throw new Error('font downloads are off in the browser build')
}
