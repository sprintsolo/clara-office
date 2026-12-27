import type { OpenFailure } from './protocol'

let isRead = false
let isShownInWord = false
let takeFailure: (failure: OpenFailure) => boolean = () => false

export const documentWasRead = (): void => void (isRead = true)
export const wasDocumentRead = (): boolean => isRead

export const wordShowsDocument = (): void => void (isShownInWord = true)
export const doesWordShowDocument = (): boolean => isShownInWord

export const didApplicationTakeFailure = (failure: OpenFailure): boolean => takeFailure(failure)
export const onDocumentFailure = (take: typeof takeFailure): void => void (takeFailure = take)

let isNew = false
export const documentIsNew = (): void => void (isNew = true)
export const isDocumentNew = (): boolean => isNew
