import { PDFArray, PDFDocument, PDFName } from 'pdf-lib'
import { writePdfAtomically } from '../../../apps/pdf/src/main/atomic-write'
import { flattenPrintableAnnotations } from '../../../apps/pdf/src/main/print-imposition'
import * as original from '../../../apps/pdf/src/main/save-pdf'
import { allLockedAsBefore, lockedAsBefore } from '../../apps/pdf-locked-again'
import {
  addedFile,
  changesPages,
  extracted,
  fileOf,
  insertInto,
  joined,
  noteXfaFormOf,
  replaceIn,
  splitInto,
  standInFor,
  withPagesOf,
} from '../../apps/pdf-pages'
import { loadPdfium } from '../../apps/pdf-pdfium'
import { drawPresentValues } from '../../pdf/draw-fields'
import { assertOpensWith } from '../../pdf/lock'
import { readFile, rename, rm, writeFile } from '../node/fs-promises'
import { decryptDocument } from './pdf-crypt'

export * from '../../../apps/pdf/src/main/save-pdf'

const read = async (path: string) => (await readFile(path)) as Uint8Array

export const savePdfToPath: typeof original.savePdfToPath = async (source, target, request) => {
  const { encryption, decryption, protectionDirty } = request
  const hasNewPages = changesPages(request)
  if (!encryption && !hasNewPages) return original.savePdfToPath(source, target, request)
  const keepsItsLock = protectionDirty === false && decryption
  const password = (keepsItsLock ? decryption : encryption)?.userPassword ?? ''
  if (hasNewPages) {
    const passwordOfSource = (decryption ?? encryption)?.userPassword ?? ''
    await noteXfaFormOf((await decryptDocument(await read(source), passwordOfSource)).bytes)
  }
  const beside = `${target}.${crypto.randomUUID()}.tmp`
  try {
    const { deletedPages: _, pageOrder: __, ...withoutPages } = request
    const skips = await original.savePdfToPath(source, beside, withoutPages)
    if (hasNewPages) {
      const withPages = (unlocked: Uint8Array) => withPagesOf(unlocked, request)
      await writeFile(beside, await lockedAsBefore(await read(beside), withPages, password))
    }
    if (encryption) await assertOpensWith(password, await read(beside), loadPdfium)
    await rename(beside, target)
    return skips
  } finally {
    await rm(beside, { force: true })
  }
}

export const extractPagesBytes: typeof original.extractPagesBytes = (file, pages) =>
  lockedAsBefore(file, (unlocked) => extracted(unlocked, pages))

export const splitPdfBytes: typeof original.splitPdfBytes = (file, pagesInEach) =>
  allLockedAsBefore(file, (unlocked) => splitInto(unlocked, pagesInEach))

export const mergePdfBytes: typeof original.mergePdfBytes = async (first, others) => {
  let appended = 0
  const merged = await lockedAsBefore(first, async (unlocked) => {
    const made = await joined(unlocked, others)
    appended = made.appended
    return made.merged
  })
  return { merged, appended }
}

export const loadPdfFile: typeof original.loadPdfFile = async (path) => addedFile(await read(path))
export const insertPdfIn: typeof original.insertPdfIn = insertInto
export const replacePagesIn: typeof original.replacePagesIn = replaceIn

export const editPdfFile: typeof original.editPdfFile = async <T>(
  path: string,
  edit: (document: PDFDocument) => T | Promise<T>,
) => {
  const file = await read(path)
  let value: T
  const made = await lockedAsBefore(file, async (unlocked) => {
    const standIn = await standInFor(unlocked)
    value = await edit(standIn)
    const isWritten = fileOf(standIn) !== unlocked
    if (isWritten || unlocked === file) return fileOf(standIn)
    const document = await PDFDocument.load(unlocked, { updateMetadata: false })
    value = await edit(document)
    return document.save({ useObjectStreams: false, updateFieldAppearances: false })
  })
  if (made === file) return original.editPdfFile(path, edit)
  await writePdfAtomically(path, made)
  return value!
}

export const splitPagesBytes: typeof original.splitPagesBytes = (file, perPage) =>
  lockedAsBefore(file, (unlocked) => original.splitPagesBytes(unlocked, perPage))

/** GenOffice adds the drawing to the list of contents, which pages can share. */
function giveEachPageItsContents(document: PDFDocument): void {
  for (const { node } of document.getPages()) {
    const contents = node.Contents()
    if (contents instanceof PDFArray) node.set(PDFName.Contents, contents.clone())
  }
}

async function withDrawnAnnotations(file: Uint8Array): Promise<Uint8Array> {
  const document = await PDFDocument.load(file, { updateMetadata: false })
  await drawPresentValues(document)
  giveEachPageItsContents(document)
  flattenPrintableAnnotations(document)
  return document.save({ useObjectStreams: false, updateFieldAppearances: false })
}

export const mergePagesBytes: typeof original.mergePagesBytes = (file, options) =>
  lockedAsBefore(file, async (unlocked) =>
    original.mergePagesBytes(await withDrawnAnnotations(unlocked), options),
  )
