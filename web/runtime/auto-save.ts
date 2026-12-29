let isOn = false
export const switchAutoSave = (on: boolean): void => void (isOn = on)
export const isAutoSaveOn = (): boolean => isOn
