import { savePdfToPath, type SavePdfSkips } from '../../../../apps/pdf/src/main/save-pdf'
import { validateTextEdits } from '../../../../apps/pdf/src/main/text-edit'
import type { SavePdfRequest, TextEditInput } from '../../../../apps/pdf/src/shared/ipc'
import { changePropertiesInXmpToo } from '../../../pdf/properties-in-xmp'
import { readFileSync, rmSync, writeFileSync } from '../../../runtime/node/fs'
import { EditFailure } from '../editing'
import type { Request } from './edits'

const AUTHOR = 'Clara Office'
/** As GenOffice's editor takes it for its notice. */
const NOT_FOUND_AFTER = /^save-verify-failed pages=([\d,]+): (.*); the file was not written$/

changePropertiesInXmpToo()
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

/** GenOffice names a text that it left out by its page and its words, which several edits can share. */
async function editOf(
  { pageIndex, oldText }: SavePdfSkips['skippedTextEdits'][number],
  texts: readonly TextOf[],
  file: Uint8Array,
): Promise<{ edit: number; earlierEdit: number | null }> {
  const possible = texts.filter(
    ({ input }) => input.pageIndex === pageIndex && input.oldText === oldText,
  )
  if (possible.length > 1)
    for (const { edit, input } of possible) {
      const [alone] = await validateTextEdits(file, [input])
      if (alone!.reason !== null) return { edit, earlierEdit: null }
    }
  const earlier = possible.at(-2)
  return { edit: possible.at(-1)!.edit, earlierEdit: earlier ? earlier.edit : null }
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
  const [, pages, reason] = NOT_FOUND_AFTER.exec(error instanceof Error ? error.message : '') ?? []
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
  const path = `/edited-${++saves}.pdf`
  writeFileSync(path, file)
  try {
    const skipped = await savePdfToPath(path, path, { path, ...combined(requests) })
    const failure = await failureIn(skipped, requests, file)
    if (failure) throw failure
    return new Uint8Array(readFileSync(path) as Buffer)
  } catch (error) {
    throw lostWords(error, requests) ?? error
  } finally {
    rmSync(path, { force: true })
  }
}
