import { PDFArray, PDFDict, PDFHexString, PDFName, PDFString, type PDFDocument } from 'pdf-lib'
import { applyAttachments } from '../../../pdf/attachments'
import { EditFailure } from '../editing'
import type { Request } from './rule'

const key = (text: string) => PDFName.of(text)

/** GenOffice finds an attached file by its entry in the document, which need not be the name of the file. */
function entryOf({ catalog }: PDFDocument, name: string): string {
  const entries = catalog
    .lookupMaybe(key('Names'), PDFDict)
    ?.lookupMaybe(key('EmbeddedFiles'), PDFDict)
    ?.lookupMaybe(key('Names'), PDFArray)
  for (let index = 0; index + 1 < (entries?.size() ?? 0); index += 2) {
    const file = entries!.lookupMaybe(index + 1, PDFDict)
    const called =
      file?.lookupMaybe(key('UF'), PDFString, PDFHexString) ??
      file?.lookupMaybe(key('F'), PDFString, PDFHexString)
    if (called?.decodeText() === name)
      return entries!.lookup(index, PDFString, PDFHexString).decodeText()
  }
  return name
}

export function changeAttachments(document: PDFDocument, requests: readonly Request[]): void {
  for (const [edit, { attachments }] of requests.entries())
    try {
      if (attachments)
        applyAttachments(document, {
          ...attachments,
          remove: attachments.remove?.map((name) => entryOf(document, name)),
        })
    } catch (error) {
      throw new EditFailure('apply', edit, error instanceof Error ? error.message : String(error))
    }
}
