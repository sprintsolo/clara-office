import { PasswordException, PasswordResponses } from 'pdfjs-dist/legacy/build/pdf.mjs'
import * as original from '../../../apps/pdf/src/renderer/open-document'
import { isNextQuestionAnswered } from '../../apps/pdf-owner-password'

export * from '../../../apps/pdf/src/renderer/open-document'

/** A document that opens without a password is never asked about. */
export const loadPdfForView: typeof original.loadPdfForView = async (
  api,
  path,
  password,
  onStale,
) => {
  if (password === undefined && isNextQuestionAnswered())
    throw new PasswordException('the owner has a password', PasswordResponses.NEED_PASSWORD)
  return original.loadPdfForView(api, path, password, onStale)
}
