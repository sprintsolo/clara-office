let end = async (): Promise<void> => {}
export const awaitSavesWith = (until: typeof end): void => void (end = until)
/** GenOffice goes on after the file is written: it reads the file again and gives the document its name. */
export const untilSavesEndInPage = (): Promise<void> => end()
