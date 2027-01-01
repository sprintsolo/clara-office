import { PDFDocument, type PDFImage } from 'pdf-lib'
import {
  editPdfFile,
  savePdfToPath,
  type SavePdfSkips,
} from '../../../../apps/pdf/src/main/save-pdf'
import type {
  DrawingInput,
  SavePdfRequest,
  TextEditInput,
} from '../../../../apps/pdf/src/shared/ipc'
import { readFileSync, rmSync, writeFileSync } from '../../../runtime/node/fs'
import { EditFailure } from '../editing'
import type { Request } from './rule'
import { finishWhatGenOfficeLeaves, writtenWhole } from './whole-file'

const AUTHOR = 'Clara Office'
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
    rotations: all(({ rotations }) => rotations),
    imageEdits: all(({ imageEdits }) => imageEdits),
    stamps: all(({ stamps }) => stamps),
    ...(requests.some(({ metadata }) => metadata) && {
      metadata: Object.assign({}, ...requests.map(({ metadata }) => metadata)),
    }),
    outline: requests.find(({ outline }) => outline)?.outline,
    annotationAuthor: AUTHOR,
    formValues: [],
  }
}

async function inMemory(
  file: Uint8Array,
  change: (path: string) => Promise<void>,
): Promise<Uint8Array> {
  const path = `/edited-${++saves}.pdf`
  writeFileSync(path, file)
  try {
    await change(path)
    return new Uint8Array(readFileSync(path) as Buffer)
  } finally {
    rmSync(path, { force: true })
  }
}

async function saved(file: Uint8Array, request: Omit<SavePdfRequest, 'path'>) {
  let skipped!: SavePdfSkips
  const bytes = await inMemory(file, async (path) => {
    skipped = await savePdfToPath(path, path, { path, ...request })
  })
  return { skipped, bytes }
}

const { embedPng } = PDFDocument.prototype
const embedded = new WeakMap<PDFDocument, Map<string, Promise<PDFImage>>>()
/** GenOffice embeds the picture of a watermark or a stamp again for each page that shows it. */
PDFDocument.prototype.embedPng = function (this: PDFDocument, png) {
  if (typeof png !== 'string') return embedPng.call(this, png)
  const known = embedded.get(this) ?? new Map<string, Promise<PDFImage>>()
  embedded.set(this, known)
  const image = known.get(png) ?? embedPng.call(this, png)
  known.set(png, image)
  return image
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
  return { edit: possible.at(-1)!.edit, earlierEdit: possible.at(-2)?.edit ?? null }
}

async function failureIn(
  { skippedTextEdits, skippedTextInserts, skippedImageEdits, skippedStampMoves }: SavePdfSkips,
  requests: readonly Request[],
  file: Uint8Array,
): Promise<EditFailure | undefined> {
  const [text] = skippedTextEdits
  const [insert] = skippedTextInserts
  const [picture] = skippedImageEdits
  const [stamp] = skippedStampMoves
  const failureOf = (edit: number, { reason }: { reason: string }) =>
    new EditFailure('apply', edit, `${reason}.`)
  if (text) {
    const texts = requests.flatMap(({ textEdits = [] }, edit) =>
      textEdits.map((input) => ({ edit, input })),
    )
    const { edit, earlierEdit } = await editOf(text, texts, file)
    return new EditFailure('apply', edit, text.reason, earlierEdit)
  }
  if (insert) {
    const edits = requests.flatMap(({ textInserts = [] }, edit) => textInserts.map(() => edit))
    return new EditFailure('apply', edits[insert.editIndex]!, insert.reason)
  }
  if (picture) {
    const edits = requests.flatMap(({ imageEdits = [] }, edit) => imageEdits.map(() => edit))
    return failureOf(edits[picture.editIndex]!, picture)
  }
  if (!stamp) return
  const isMoved = (drawing: DrawingInput) =>
    drawing.kind === 'image' &&
    drawing.pageIndex === stamp.pageIndex &&
    drawing.saved?.rect === stamp.rect
  return failureOf(
    requests.findIndex(({ drawings = [] }) => drawings.some(isMoved)),
    stamp,
  )
}

function lostWords(error: unknown, requests: readonly Request[]): EditFailure | undefined {
  const [, pages, reason] =
    GENOFFICE_VERIFY_FAILURE.exec(error instanceof Error ? error.message : '') ?? []
  if (!pages) return
  const isOn = ({ pageIndex }: { pageIndex: number }) =>
    pages.split(',').includes(String(pageIndex + 1))
  const edits = requests.flatMap(({ textEdits = [], textInserts = [], imageEdits = [] }, edit) =>
    [...textEdits, ...textInserts, ...imageEdits].some(isOn) ? edit : [],
  )
  return new EditFailure('save', edits.length === 1 ? edits[0]! : null, `${reason}.`)
}

export async function savedByGenOffice(
  file: Uint8Array,
  requests: readonly Request[],
  { whole }: { whole: boolean },
): Promise<Uint8Array> {
  const remake = requests.find((request) => request.remake)?.remake
  if (remake) return remake(file)
  const request = combined(requests)
  try {
    const { skipped, bytes } = await saved(file, request)
    const failure = await failureIn(skipped, requests, file)
    if (failure) throw failure
    if (whole) return await writtenWhole(bytes, request, requests)
    return await inMemory(bytes, (path) =>
      editPdfFile(path, (document) => void finishWhatGenOfficeLeaves(document, request, requests)),
    )
  } catch (error) {
    throw lostWords(error, requests) ?? error
  }
}
