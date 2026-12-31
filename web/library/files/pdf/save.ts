import { PDFDocument, type PDFForm } from 'pdf-lib'
import { savePdfToPath, type SavePdfSkips } from '../../../../apps/pdf/src/main/save-pdf'
import type { SavePdfRequest, TextEditInput } from '../../../../apps/pdf/src/shared/ipc'
import { readFileSync, rmSync, writeFileSync } from '../../../runtime/node/fs'
import { EditFailure } from '../editing'
import type { Request } from './edits'
import { writtenWhole } from './whole-file'

const AUTHOR = 'Clara Office'
const FORM_WITHOUT_FIELDS = { getFields: () => [] } as Partial<PDFForm> as PDFForm
/**
 * GenOffice draws each field without a picture of its own at every save, in another font, and pdf-lib drops the XFA of a
 * form that it opens. No edit of this package changes a field.
 */
PDFDocument.prototype.getForm = () => FORM_WITHOUT_FIELDS

const GENOFFICE_VERIFY_FAILURE =
  /^save-verify-failed pages=([\d,]+): (.*); the file was not written$/

let saves = 0

type TextOf = { edit: number; input: TextEditInput }

function combined(requests: readonly Request[]): Omit<SavePdfRequest, 'path'> {
  const all = <Item>(of: (request: Request) => Item[] | undefined): Item[] =>
    requests.flatMap((request) => of(request) ?? [])
  const deletions = all(({ annotDeletes }) => annotDeletes)
  return {
    markups: all(({ markups }) => markups),
    drawings: all(({ drawings }) => drawings),
    annotDeletes: deletions.filter(
      ({ pageIndex, objNum }, index) =>
        deletions.findIndex((other) => other.pageIndex === pageIndex && other.objNum === objNum) ===
        index,
    ),
    noteEdits: all(({ noteEdits }) => noteEdits),
    textEdits: all(({ textEdits }) => textEdits),
    textInserts: all(({ textInserts }) => textInserts),
    ...(requests.some(({ metadata }) => metadata) && {
      metadata: Object.assign({}, ...requests.map(({ metadata }) => metadata)),
    }),
    annotationAuthor: AUTHOR,
    formValues: [],
    stamps: [],
  }
}

async function saved(file: Uint8Array, request: Omit<SavePdfRequest, 'path'>) {
  const path = `/edited-${++saves}.pdf`
  writeFileSync(path, file)
  try {
    const skipped = await savePdfToPath(path, path, { path, ...request })
    return { skipped, bytes: new Uint8Array(readFileSync(path) as Buffer) }
  } finally {
    rmSync(path, { force: true })
  }
}

const overlap = ({ rect: a }: TextEditInput, { rect: b }: TextEditInput) =>
  a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3]

/** GenOffice names a text that it left out by its page and its words, which several edits can share. */
async function editOf(
  { pageIndex, oldText }: SavePdfSkips['skippedTextEdits'][number],
  texts: readonly TextOf[],
  file: Uint8Array,
): Promise<{ edit: number; earlierEdit: number | null }> {
  const onPage = texts.filter(({ input }) => input.pageIndex === pageIndex)
  const possible = onPage.filter(({ input }) => input.oldText === oldText)
  for (const { edit, input } of possible) {
    const { skipped } = await saved(file, combined([{ textEdits: [input] }]))
    if (skipped.skippedTextEdits.length) return { edit, earlierEdit: null }
  }
  for (const { edit, input } of possible) {
    const earlier = onPage.find((other) => other.edit < edit && overlap(other.input, input))
    if (earlier) return { edit, earlierEdit: earlier.edit }
  }
  return { edit: possible.at(-1)!.edit, earlierEdit: null }
}

async function failureIn(
  { skippedTextEdits, skippedTextInserts }: SavePdfSkips,
  requests: readonly Request[],
  file: Uint8Array,
): Promise<EditFailure | undefined> {
  const [text] = skippedTextEdits
  const [insert] = skippedTextInserts
  if (text) {
    const texts = requests.flatMap(({ textEdits = [] }, edit) =>
      textEdits.map((input) => ({ edit, input })),
    )
    const { edit, earlierEdit } = await editOf(text, texts, file)
    return new EditFailure('apply', edit, text.reason, earlierEdit)
  }
  if (!insert) return
  const edits = requests.flatMap(({ textInserts = [] }, edit) => textInserts.map(() => edit))
  return new EditFailure('apply', edits[insert.editIndex]!, insert.reason)
}

function lostWords(error: unknown, requests: readonly Request[]): EditFailure | undefined {
  const [, pages, reason] =
    GENOFFICE_VERIFY_FAILURE.exec(error instanceof Error ? error.message : '') ?? []
  if (!pages) return
  const isOn = ({ pageIndex }: { pageIndex: number }) =>
    pages.split(',').includes(String(pageIndex + 1))
  const edits = requests.flatMap(({ textEdits = [], textInserts = [] }, edit) =>
    [...textEdits, ...textInserts].some(isOn) ? edit : [],
  )
  return new EditFailure('save', edits.length === 1 ? edits[0]! : null, `${reason}.`)
}

export async function savedByGenOffice(
  file: Uint8Array,
  requests: readonly Request[],
): Promise<Uint8Array> {
  const request = combined(requests)
  try {
    const { skipped, bytes } = await saved(file, request)
    const failure = await failureIn(skipped, requests, file)
    if (failure) throw failure
    return await writtenWhole(bytes, request)
  } catch (error) {
    throw lostWords(error, requests) ?? error
  }
}
