import { closeDocument, docsCatalog, openDocument } from '../../../../packages/cli/src/formats/docx'
import { ensureDom } from '../../../../packages/cli/src/dom'
import type { Edit, Place, ReadAnswer, Supported } from '../contract'
import { EditFailure, editFile, refusalOf, type EditableFormat, type NameOf } from '../editing'
import { problemWith, withPlaces } from '../fields'
import { documentEdits as editsOf, ruleOf, whyNotSupported } from './edits'
import { COMMENTS_PART, NOTE_PARTS } from './parts'
import { readDocument } from './read'
import { Sessions } from './sessions'

function placesOf(edit: Edit): Place[] {
  const found: Place[] = []
  withPlaces(ruleOf(edit)!.shape, edit, ({ shape, value }) => {
    if (/^(?:block|after)$/.test(shape.place!) && typeof value === 'number' && value >= 0)
      found.push({ block: value })
    if (shape.place === 'section' && typeof value === 'number') found.push({ section: value })
    if (shape.place === 'comment' && typeof value === 'string')
      found.push({ part: COMMENTS_PART, id: value })
    if (shape.place === 'note' && typeof value === 'string' && edit.kind !== undefined)
      found.push({ part: NOTE_PARTS[edit.kind as keyof typeof NOTE_PARTS], id: value })
  })
  return found
}

function assertShape(edit: Edit, index: number): void {
  const { shape, problem: more } = ruleOf(edit)!
  const missing = shape.required!.find((key) => shape.properties![key]!.place && edit[key] == null)
  if (missing) throw new EditFailure('address', index, `"${missing}" is missing.`)
  const problem = problemWith(shape, edit, '') ?? more?.(edit)
  if (problem) throw new EditFailure('apply', index, `${edit.op}: ${problem}`)
}

async function open(source: Uint8Array, nameOf: NameOf, edits: readonly Edit[]) {
  await ensureDom()
  return Sessions.open(source, nameOf, edits)
}

const DOCUMENT: EditableFormat = { format: 'docx', whyNotSupported, assertShape, placesOf, open }
export const editDocument = (source: Uint8Array, edits: readonly Edit[]) =>
  editFile(DOCUMENT, source, edits)

export async function readDocumentFile(source: Uint8Array): Promise<ReadAnswer> {
  try {
    await ensureDom()
    const doc = await openDocument(source)
    try {
      return { status: 'done', format: 'docx', content: readDocument(doc) }
    } finally {
      closeDocument(doc)
    }
  } catch (error) {
    return refusalOf(error, 'open')
  }
}

export async function documentEdits(): Promise<Supported[]> {
  await ensureDom()
  return editsOf((await docsCatalog()).catalog)
}
