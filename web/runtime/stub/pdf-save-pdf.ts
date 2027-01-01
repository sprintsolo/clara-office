import { getUiLang } from '@genoffice/i18n'
import { PDFDocument } from 'pdf-lib'
import * as original from '../../../apps/pdf/src/main/save-pdf'
import { allLockedAsBefore, lockedAsBefore } from '../../apps/pdf-locked-again'
import { PDF_MENU_LABELS } from '../../apps/pdf-menu-labels'
import {
  addedFile,
  changesPages,
  extracted,
  fileOf,
  insertInto,
  joined,
  leaveSignaturesOut,
  noteXfaFormThatSavingDrops,
  replaceIn,
  splitInto,
  standInFor,
  withoutSignatures,
  withPagesOf,
} from '../../apps/pdf-pages'
import { loadPdfium } from '../../apps/pdf-pdfium'
import { fillsBeside, redacted } from '../../apps/pdf-redaction'
import { withDrawnAnnotations } from '../../pdf/drawn-annotations'
import { willBeAppended } from '../../pdf/appended'
import { hasHiddenLayers } from '../../pdf/layers'
import { assertOpensWith } from '../../pdf/lock'
import { mayCarrySignature } from '../../pdf/signatures'
import { readFile, rename, rm, writeFile } from '../node/fs-promises'
import { decryptDocument } from './pdf-crypt'

export * from '../../../apps/pdf/src/main/save-pdf'

const read = async (path: string) => (await readFile(path)) as Uint8Array

let lastLanding: Promise<unknown> = Promise.resolve()
function landOneByOne(land: () => Promise<void>): Promise<void> {
  const landing = lastLanding.then(land)
  lastLanding = landing.catch(() => {})
  return landing
}

async function writeUnlessChanged<T>(
  source: string,
  target: string,
  write: (file: Uint8Array, beside: string) => Promise<T>,
): Promise<T> {
  const file = await read(source)
  const beside = `${target}.${crypto.randomUUID()}.tmp`
  try {
    const result = await write(file, beside)
    await landOneByOne(async () => {
      if (Buffer.compare(file, await read(source)) !== 0)
        throw new Error('The file was changed while it was being saved.')
      await rename(beside, target)
    })
    return result
  } finally {
    await rm(beside, { force: true })
  }
}

export const savePdfToPath: typeof original.savePdfToPath = async (source, target, request) => {
  const { encryption, decryption, protectionDirty } = request
  const { deletedPages: _, pageOrder: __, redactions, ...others } = request
  if (redactions) others.staticFormFills = fillsBeside(others.staticFormFills, redactions)
  const isMadeAnew = redactions || changesPages(request)
  const mayBeAppended = !encryption && !decryption && !isMadeAnew
  if (mayBeAppended && !mayCarrySignature(await read(source)))
    return original.savePdfToPath(source, target, others)
  const keepsItsLock = protectionDirty === false && decryption
  const password = (keepsItsLock ? decryption : encryption)?.userPassword ?? ''
  return writeUnlessChanged(source, target, async (file, beside) => {
    if (isMadeAnew) {
      const passwordOfSource = (decryption ?? encryption)?.userPassword ?? ''
      await noteXfaFormThatSavingDrops((await decryptDocument(file, passwordOfSource)).bytes)
    }
    const write = (from: string) => original.savePdfToPath(from, beside, others)
    const writeUnsigned = async () => {
      const unsign = (unlocked: Uint8Array) => withoutSignatures('save', unlocked)
      await writeFile(beside, await lockedAsBefore(file, unsign, decryption?.userPassword))
      return write(beside)
    }
    const isSigned = mayCarrySignature(file)
    let skips = await (isSigned && !mayBeAppended ? writeUnsigned() : write(source))
    if (isSigned && mayBeAppended) {
      const written = await read(beside)
      const isAppended = Buffer.compare(written.subarray(0, file.length), file) === 0
      if (!isAppended) skips = await writeUnsigned()
    }
    if (isMadeAnew) {
      const make = (unlocked: Uint8Array) =>
        redactions
          ? redacted(unlocked, redactions, request.staticFormFills)
          : withPagesOf(unlocked, request)
      await writeFile(beside, await lockedAsBefore(await read(beside), make, password))
    }
    if (encryption) await assertOpensWith(password, await read(beside), loadPdfium)
    return skips
  })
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

export const cropPagesIn: typeof original.cropPagesIn = (document, ...areas) => {
  if (!willBeAppended(document)) leaveSignaturesOut('cropPages', document)
  original.cropPagesIn(document, ...areas)
}
export const setPageSizeIn: typeof original.setPageSizeIn = (document, ...size) => {
  if (!willBeAppended(document)) leaveSignaturesOut('setPageSize', document)
  original.setPageSizeIn(document, ...size)
}

export const editPdfFile: typeof original.editPdfFile = <T>(
  path: string,
  edit: (document: PDFDocument) => T | Promise<T>,
) =>
  writeUnlessChanged(path, path, async (file, beside) => {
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
    await writeFile(beside, made)
    return made === file ? original.editPdfFile(beside, edit) : value!
  })

async function withoutHiddenLayers(file: Uint8Array): Promise<PDFDocument> {
  const document = await PDFDocument.load(file, { updateMetadata: false })
  if (hasHiddenLayers(document)) throw new Error(PDF_MENU_LABELS[getUiLang()].hiddenLayers)
  return document
}

export const splitPagesBytes: typeof original.splitPagesBytes = (file, perPage) =>
  lockedAsBefore(file, async (unlocked) => {
    await withoutHiddenLayers(unlocked)
    return original.splitPagesBytes(await withoutSignatures('splitPages', unlocked), perPage)
  })

export const mergePagesBytes: typeof original.mergePagesBytes = (file, options) =>
  lockedAsBefore(file, async (unlocked) => {
    const document = await withoutHiddenLayers(unlocked)
    leaveSignaturesOut('mergePages', document)
    return original.mergePagesBytes(await withDrawnAnnotations(document), options)
  })
