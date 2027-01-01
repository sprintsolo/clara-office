import './node-version'
import type {
  Capabilities,
  Edit,
  EditAnswer,
  EditRequest,
  Format,
  ReadAnswer,
  FileRequest,
  ReadRequest,
  Refusal,
} from './contract'
import { documentEdits, editDocument, readDocumentFile } from './docx'
import { deckEdits, editDeck, readDeckFile } from './pptx'
import { editPdf, pdfEdits, readPdf } from './pdf'
import { unlock, type Unlocked } from './lock'
import { recognise } from './recognise'
import { assertRead, filesToAppend, ownCopyOf, viewForThisCall } from './request'
import { leastMemoryMb, tooMuchText } from './size'
import { editWorkbook, readWorkbookFile, workbookEdits } from './xlsx'

export type * from './contract'

type Options = Pick<EditRequest, 'password' | 'allowStaleFormulas' | 'allowChangeAfterSigning'>
const FORMATS = {
  docx: { edit: editDocument, read: readDocumentFile },
  pptx: { edit: editDeck, read: readDeckFile },
  xlsx: {
    edit: (source: Uint8Array, edits: readonly Edit[], { allowStaleFormulas }: Options) =>
      editWorkbook(source, edits, allowStaleFormulas),
    read: readWorkbookFile,
  },
  pdf: {
    edit: editPdf,
    read: readPdf,
  },
}
const ONLY_A_PDF_IS_SEARCHED: Refusal = {
  status: 'unsupported',
  edit: null,
  reason: 'Only a PDF is searched. Leave out "find", and look in the content.',
}

async function open(
  { source, password }: FileRequest,
  call: 'edit' | 'read',
  mostMb: number,
  toAppend: readonly Uint8Array[] = [],
): Promise<(Unlocked & (typeof FORMATS)[Format]) | Refusal> {
  const file = await unlock(viewForThisCall(source), password)
  if ('status' in file) return file
  if (leastMemoryMb([file.bytes, ...toAppend], call) > mostMb) return tooMuchText(mostMb)
  const found = recognise(file.bytes)
  return 'reason' in found
    ? { status: 'unsupported', edit: null, reason: found.reason }
    : { ...file, ...FORMATS[found.format] }
}

/**
 * Does the work of `edit` in this process, for a caller that has locked it down already.
 * The limits on time and memory are then the caller's own to keep.
 */
export async function edit(request: EditRequest): Promise<EditAnswer>
export async function edit(request: EditRequest, mostMb = Infinity): Promise<EditAnswer> {
  const { edits, allowStaleFormulas, allowChangeAfterSigning, ...file } = ownCopyOf(request)
  const opened = await open(file, 'edit', mostMb, filesToAppend(edits))
  if ('status' in opened) return opened
  const { password } = file
  const options = { password, allowStaleFormulas, allowChangeAfterSigning }
  const answer = await opened.edit(opened.bytes, edits, options)
  if (answer.status !== 'done') return answer
  const bytes = await opened.lockAsBefore(answer.bytes)
  return 'status' in bytes ? bytes : { ...answer, bytes }
}

/** Does the work of `read` in this process. */
export async function read(request: ReadRequest): Promise<ReadAnswer>
export async function read(request: ReadRequest, mostMb = Infinity): Promise<ReadAnswer> {
  const { source, password, find } = request
  assertRead({ source, password, find })
  const opened = await open({ source, password }, 'read', mostMb)
  if ('status' in opened) return opened
  if (find && opened.read !== readPdf) return ONLY_A_PDF_IS_SEARCHED
  return opened.read(opened.bytes, { password, find })
}

/** Does the work of `capabilities` in this process. */
export async function capabilities(): Promise<Capabilities> {
  return { docx: await documentEdits(), xlsx: workbookEdits(), pptx: deckEdits(), pdf: pdfEdits() }
}
