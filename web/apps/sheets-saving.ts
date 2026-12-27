let untilSaved = async (): Promise<void> => {}
export const awaitSavesWith = (until: typeof untilSaved): void => void (untilSaved = until)
export const untilWorkbookIsSaved = (): Promise<void> => untilSaved()
