/** A page cannot list the system's font folders: every scan finds nothing. */
export const scanFontDirs = (tasks: unknown[]): undefined[] => new Array(tasks.length)
