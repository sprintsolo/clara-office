import './node-version'
import type {
  Capabilities,
  EditAnswer,
  EditRequest,
  ReadAnswer,
  ReadRequest,
  Unsupported,
} from './contract'
import { documentEdits, editDocument, readDocumentFile } from './docx'
import { deckEdits, editDeck, readDeckFile } from './pptx'
import { recognise } from './recognise'
import { assertSource, ownCopyOf, viewForThisCall } from './request'
import { editWorkbook, readWorkbookFile, workbookEdits } from './xlsx'

export type * from './contract'

const FORMATS = {
  docx: { edit: editDocument, read: readDocumentFile },
  pptx: { edit: editDeck, read: readDeckFile },
  xlsx: { edit: editWorkbook, read: readWorkbookFile },
}

function formatOf(source: Uint8Array): (typeof FORMATS)[keyof typeof FORMATS] | Unsupported {
  const found = recognise(source)
  return 'reason' in found
    ? { status: 'unsupported', edit: null, reason: found.reason }
    : FORMATS[found.format]
}

/**
 * Does the work of `edit` in this process, for a caller that has locked it down already.
 * The limits on time and memory are then the caller's own to keep.
 */
export async function edit(request: EditRequest): Promise<EditAnswer> {
  const { edits, allowStaleFormulas } = ownCopyOf(request)
  const source = viewForThisCall(request.source)
  const format = formatOf(source)
  return 'reason' in format ? format : format.edit(source, edits, allowStaleFormulas)
}

/** Does the work of `read` in this process. */
export async function read(request: ReadRequest): Promise<ReadAnswer> {
  assertSource(request)
  const source = viewForThisCall(request.source)
  const format = formatOf(source)
  return 'reason' in format ? format : format.read(source)
}

/** Does the work of `capabilities` in this process. */
export async function capabilities(): Promise<Capabilities> {
  return { docx: await documentEdits(), xlsx: workbookEdits(), pptx: deckEdits() }
}
