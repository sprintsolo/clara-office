import { PasswordException, PasswordResponses } from 'pdfjs-dist/legacy/build/pdf.mjs'
import * as original from '../../../apps/pdf/src/renderer/open-document'
import { isNextQuestionAnswered } from '../../apps/pdf-owner-password'

export * from '../../../apps/pdf/src/renderer/open-document'

let passwordOfShown: string | undefined

/** A document that opens without a password is never asked about. */
export const loadPdfForView: typeof original.loadPdfForView = async (
  api,
  path,
  password,
  onStale,
) => {
  if (password === undefined && isNextQuestionAnswered())
    throw new PasswordException('the owner has a password', PasswordResponses.NEED_PASSWORD)
  passwordOfShown = password
  return original.loadPdfForView(api, path, password, onStale)
}

/** GenOffice opens the file again to print it, and gives no password. */
export const openPdfFile: typeof original.openPdfFile = async (api, path) => {
  if (passwordOfShown === undefined) return original.openPdfFile(api, path)
  let onStale = () => {}
  const replaced = new Promise<never>((_resolve, reject) => {
    onStale = () => reject(new original.StaleSourceError())
  })
  replaced.catch(() => {})
  const { task } = await original.loadPdfForView(
    api,
    () => path,
    passwordOfShown,
    () => onStale(),
  )
  const close = () => void task.destroy().catch(() => {})
  try {
    return { doc: await Promise.race([task.promise, replaced]), replaced, close }
  } catch (error) {
    close()
    throw error
  }
}
