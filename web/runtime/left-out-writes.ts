let isUnwanted = (_path: string): boolean => false
export const leaveOutWrites = (isUnwantedPath: (path: string) => boolean): void =>
  void (isUnwanted = isUnwantedPath)
export const isLeftOut = (path: string): boolean => isUnwanted(path)
