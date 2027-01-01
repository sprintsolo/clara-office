import { getUiLang } from '@genoffice/i18n'
import { PDFDocument, PDFName } from 'pdf-lib'
import type { SavePdfRequest } from '../../apps/pdf/src/shared/ipc'
import {
  composePdf,
  hasXfaForm,
  PagesMadeByXfa,
  type ChoosePages,
  type LostPart,
  type PagePick,
} from '../pdf/compose'
import { dropSignatures } from '../pdf/compose/form'
import { isLocked } from '../pdf/lock'
import { dropWhatNothingRefersTo } from '../pdf/unreferenced'
import { PAGE_EDIT_LABELS } from './pdf-page-edit-labels'

export const PAGE_EDITS = [
  ...(['save', 'insertPdf', 'replacePages'] as const),
  ...(['cropPages', 'setPageSize'] as const),
  ...(['extractPages', 'splitPdf', 'mergePdf', 'reduceFileSize'] as const),
  ...(['splitPages', 'mergePages'] as const),
]
export type PageEdit = (typeof PAGE_EDITS)[number]

const leftOutBy = new Map(PAGE_EDITS.map((edit) => [edit, new Set<LostPart>()]))
export function takePartsLeftOut(edit: PageEdit): LostPart[] {
  const leftOut = leftOutBy.get(edit)!
  const parts = [...leftOut]
  leftOut.clear()
  return parts
}

export const notePartLeftOut = (edit: PageEdit, part: LostPart): void =>
  void leftOutBy.get(edit)!.add(part)

/** `Perms` can name a signature of a program that lets a viewer permit more (UR3). No field has that one. */
const hasUsageRights = ({ catalog }: PDFDocument) => catalog.has(PDFName.of('Perms'))

/** A signature holds for the bytes of the file that was signed, and shows as broken in one that is written anew. */
export function removeSignatures(document: PDFDocument): boolean {
  const hasRights = hasUsageRights(document)
  const isSigned = dropSignatures(document)
  if (isSigned || hasRights) dropWhatNothingRefersTo(document)
  return isSigned
}
export function leaveSignaturesOut(edit: PageEdit, document: PDFDocument): boolean {
  const isSigned = removeSignatures(document)
  if (isSigned) notePartLeftOut(edit, 'signatures')
  return isSigned
}
export async function withoutSignatures(edit: PageEdit, file: Uint8Array): Promise<Uint8Array> {
  const document = await PDFDocument.load(file, { updateMetadata: false })
  const hasRights = hasUsageRights(document)
  if (!leaveSignaturesOut(edit, document) && !hasRights) return file
  return document.save({ useObjectStreams: false, updateFieldAppearances: false })
}

const between = (from: number, to: number): number[] =>
  Array.from({ length: to - from }, (_, index) => from + index)
const pagesOf = (input: number, pages: readonly number[]): PagePick[] =>
  pages.map((page) => ({ input, page }))

function inWordsOfThePerson(error: unknown): never {
  if (!(error instanceof PagesMadeByXfa)) throw error
  throw new Error(PAGE_EDIT_LABELS[getUiLang()].madeByXfa, { cause: error })
}

async function compose(
  edit: PageEdit,
  inputs: readonly Uint8Array[],
  choose: ChoosePages,
): Promise<Uint8Array> {
  const { bytes, lost } = await composePdf(inputs, choose).catch(inWordsOfThePerson)
  for (const { what } of lost) notePartLeftOut(edit, what)
  return bytes
}

export async function noteXfaFormThatSavingDrops(file: Uint8Array): Promise<void> {
  if (await hasXfaForm(file).catch(inWordsOfThePerson)) notePartLeftOut('save', 'xfa')
}

async function assertHasNoPassword(added: Uint8Array): Promise<void> {
  if (await isLocked(added)) throw new Error(PAGE_EDIT_LABELS[getUiLang()].locked)
}

const validOf = (pages: readonly number[], count: number): number[] =>
  [...new Set(pages)].filter((page) => page >= 0 && page < count)

export const extracted = (file: Uint8Array, pages: readonly number[]): Promise<Uint8Array> =>
  compose('extractPages', [file], ([count = 0]) => pagesOf(0, validOf(pages, count)))

export async function splitInto(file: Uint8Array, pagesInEach: number): Promise<Uint8Array[]> {
  const size = Math.max(1, Math.floor(pagesInEach))
  let count = 0
  const whole = await compose('splitPdf', [file], ([pages = 0]) =>
    pagesOf(0, between(0, (count = pages))),
  )
  const split = async (part: Uint8Array, pages: number): Promise<Uint8Array[]> => {
    if (pages <= size) return [part]
    const middle = Math.ceil(pages / size / 2) * size
    const first = await compose('splitPdf', [part], () => pagesOf(0, between(0, middle)))
    const second = await compose('splitPdf', [part], () => pagesOf(0, between(middle, pages)))
    return [...(await split(first, middle)), ...(await split(second, pages - middle))]
  }
  return split(whole, count)
}

export async function joined(
  first: Uint8Array,
  others: readonly Uint8Array[],
): Promise<{ merged: Uint8Array; appended: number }> {
  for (const other of others) await assertHasNoPassword(other)
  let appended = 0
  const merged = await compose('mergePdf', [first, ...others], (counts) => {
    const all = counts.flatMap((count, input) => pagesOf(input, between(0, count)))
    appended = all.length - counts[0]!
    return all
  })
  return { merged, appended }
}

const fileBehindStandIn = new WeakMap<PDFDocument, Uint8Array>()
export async function standInFor(file: Uint8Array): Promise<PDFDocument> {
  const document = await PDFDocument.create({ updateMetadata: false })
  fileBehindStandIn.set(document, file)
  return document
}
export const fileOf = (standIn: PDFDocument): Uint8Array => fileBehindStandIn.get(standIn)!
export async function addedFile(bytes: Uint8Array): Promise<PDFDocument> {
  await assertHasNoPassword(bytes)
  return standInFor(bytes)
}

export async function insertInto(
  target: PDFDocument,
  added: PDFDocument,
  afterPage: number,
): Promise<number> {
  let inserted = 0
  const composed = await compose(
    'insertPdf',
    [fileOf(target), fileOf(added)],
    ([own = 0, more = 0]) => {
      const at = Math.min(Math.max(afterPage + 1, 0), own)
      inserted = more
      return [
        ...pagesOf(0, between(0, at)),
        ...pagesOf(1, between(0, more)),
        ...pagesOf(0, between(at, own)),
      ]
    },
  )
  fileBehindStandIn.set(target, composed)
  return inserted
}

export async function replaceIn(
  target: PDFDocument,
  added: PDFDocument,
  pages: readonly number[],
): Promise<{ removed: number; inserted: number }> {
  const counts = { removed: 0, inserted: 0 }
  const composed = await compose(
    'replacePages',
    [fileOf(target), fileOf(added)],
    ([own = 0, more = 0]) => {
      const replaced = validOf(pages, own)
      if (!replaced.length) throw new Error('replacePages: no valid pages to replace')
      const at = Math.min(...replaced)
      const stays = (page: number) => !replaced.includes(page)
      Object.assign(counts, { removed: replaced.length, inserted: more })
      return [
        ...pagesOf(0, between(0, at)),
        ...pagesOf(1, between(0, more)),
        ...pagesOf(0, between(at, own).filter(stays)),
      ]
    },
  )
  fileBehindStandIn.set(target, composed)
  return counts
}

type PageChanges = Pick<SavePdfRequest, 'blankPages' | 'deletedPages' | 'pageOrder'>
const movesPages = (order: readonly number[] = []): boolean =>
  order.some((page, position) => page !== position)
export const changesPages = ({ blankPages, deletedPages, pageOrder }: PageChanges): boolean =>
  Boolean(blankPages?.length || deletedPages?.length) || movesPages(pageOrder)

export function withPagesOf(
  file: Uint8Array,
  { deletedPages, pageOrder }: PageChanges,
): Promise<Uint8Array> {
  return compose('save', [file], ([count = 0]) => {
    const deleted = new Set(deletedPages)
    const left = between(0, count).filter((page) => !deleted.has(page))
    const order = pageOrder?.filter((page) => !deleted.has(page)) ?? []
    if (!order.length) return pagesOf(0, left.length ? left : [0])
    const ordered = new Set(order)
    if (order.length !== left.length || !left.every((page) => ordered.has(page)))
      throw new Error(
        `pageOrder must be a permutation of the surviving pages (${left.length} of ${count}); got [${order.join(', ')}]`,
      )
    return pagesOf(0, order)
  })
}
