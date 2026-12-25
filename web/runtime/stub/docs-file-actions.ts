export * from '../../../apps/docs/src/renderer/file-actions'

/**
 * The copy would stay on a disk that ends with the tab. For a document that was never saved,
 * GenOffice saves it as a file instead, so the user would get a download nobody asked for.
 */
export const writeRecoveryCopy = async (): Promise<void> => {}
