/** What becomes of the document that an application gave to the page. */
import type { OpenFailure } from './protocol'

let isRead = false
let isThere = false
let takeFailure: (failure: OpenFailure) => boolean = () => false

export const documentWasRead = (): void => void (isRead = true)
export const wasDocumentRead = (): boolean => isRead

/** Word says so itself: with the document, or with an empty one in its place. */
export const documentIsThere = (): void => void (isThere = true)
export const isDocumentThere = (): boolean => isThere

/** Tells the application. False when none waits for a document, so that the person has to be told. */
export const documentFailed = (failure: OpenFailure): boolean => takeFailure(failure)
export const onDocumentFailure = (take: typeof takeFailure): void => void (takeFailure = take)
