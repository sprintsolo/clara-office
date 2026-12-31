import { PDFArray, PDFBool, PDFDocument, PDFName } from 'pdf-lib'
import { flattenPrintableAnnotations } from '../../../apps/pdf/src/main/print-imposition'
import * as original from '../../../apps/pdf/src/main/save-pdf'
import { lockedAsBefore } from '../../apps/pdf-locked-again'
import { loadPdfium } from '../../apps/pdf-pdfium'
import { LETTER_FIELDS } from '../../pdf/draw-fields'
import { assertOpensWith } from '../../pdf/lock'
import { readFile, rename, rm } from '../node/fs-promises'

export * from '../../../apps/pdf/src/main/save-pdf'

export const savePdfToPath: typeof original.savePdfToPath = async (source, target, request) => {
  const { encryption, decryption, protectionDirty } = request
  if (!encryption) return original.savePdfToPath(source, target, request)
  const keepsItsLock = protectionDirty === false && decryption
  const { userPassword } = keepsItsLock ? decryption : encryption
  const beside = `${target}.${crypto.randomUUID()}.tmp`
  try {
    const skips = await original.savePdfToPath(source, beside, request)
    await assertOpensWith(userPassword, (await readFile(beside)) as Uint8Array, loadPdfium)
    await rename(beside, target)
    return skips
  } finally {
    await rm(beside, { force: true })
  }
}

export const extractPagesBytes: typeof original.extractPagesBytes = (file, pages) =>
  lockedAsBefore(file, (unlocked) => original.extractPagesBytes(unlocked, pages))

export const splitPagesBytes: typeof original.splitPagesBytes = (file, perPage) =>
  lockedAsBefore(file, (unlocked) => original.splitPagesBytes(unlocked, perPage))

/** A form can say that its fields are to be drawn anew, because their pictures show former values. */
async function drawFields(document: PDFDocument): Promise<void> {
  if (!document.catalog.has(PDFName.of('AcroForm'))) return
  const form = document.getForm()
  const areFormer = form.acroForm.dict.lookup(PDFName.of('NeedAppearances')) === PDFBool.True
  for (const field of form.getFields()) {
    const hasLetters = LETTER_FIELDS.some((kind) => field instanceof kind)
    if (!(areFormer && hasLetters) && !field.needsAppearancesUpdate()) continue
    try {
      field.defaultUpdateAppearances(form.getDefaultFont())
    } catch (error) {
      console.warn(error)
    }
  }
  await document.flush()
}

/** GenOffice adds the drawing to the list of contents, which pages can share. */
function giveEachPageItsContents(document: PDFDocument): void {
  for (const { node } of document.getPages()) {
    const contents = node.Contents()
    if (contents instanceof PDFArray) node.set(PDFName.Contents, contents.clone())
  }
}

/** Pages that are put on a sheet lose their form fields and comments, unless these are part of the page. */
async function withDrawnAnnotations(file: Uint8Array): Promise<Uint8Array> {
  const document = await PDFDocument.load(file, { updateMetadata: false })
  await drawFields(document)
  giveEachPageItsContents(document)
  flattenPrintableAnnotations(document)
  return document.save({ useObjectStreams: false, updateFieldAppearances: false })
}

export const mergePagesBytes: typeof original.mergePagesBytes = (file, options) =>
  lockedAsBefore(file, async (unlocked) =>
    original.mergePagesBytes(await withDrawnAnnotations(unlocked), options),
  )
