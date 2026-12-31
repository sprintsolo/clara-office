import { readFileSync } from 'node:fs'
import { PDFDict, PDFDocument, PDFName, PDFRawStream } from 'pdf-lib'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { loadPdfium, saveDoc, withDocument } from '../../apps/pdf/src/main/text-edit'
import type { SavePdfRequest } from '../../apps/pdf/src/shared/ipc'
import { decryptDocument, encryptDocumentWithOriginalProtection } from '../pdf/lock'

export const sample = (name: string) =>
  new Uint8Array(readFileSync(new URL(`samples/${name}`, import.meta.url)))
export const everythingAllowed = {
  printing: true,
  modifying: true,
  copying: true,
  annotating: true,
}

export const edited = (change: Partial<SavePdfRequest> = {}): SavePdfRequest => ({
  path: '',
  markups: [
    {
      pageIndex: 0,
      type: 'highlight',
      color: [1, 1, 0],
      quads: [[50, 60, 90, 60, 50, 50, 90, 50]],
    },
  ],
  drawings: [],
  formValues: [],
  stamps: [],
  ...change,
})

export async function readWith(file: Uint8Array, password?: string) {
  const loading = getDocument({ data: new Uint8Array(file), password, verbosity: 0 })
  try {
    const pdf = await loading.promise
    const page = await pdf.getPage(1)
    const { items } = await page.getTextContent()
    const annotations = await page.getAnnotations()
    return {
      pages: pdf.numPages,
      kinds: annotations.map(({ subtype }) => subtype as string).sort(),
      values: annotations.flatMap(({ fieldValue }) => fieldValue ?? []),
      text: items.map((item) => ('str' in item ? item.str : '')).join(' '),
      rights: await pdf.getPermissions(),
    }
  } catch (error) {
    return (error as Error).name
  } finally {
    await loading.destroy()
  }
}
export const REFUSED = 'PasswordException'

export async function withAttachment(contents: string): Promise<PDFDocument> {
  const document = await PDFDocument.load(sample('form.pdf'))
  await document.attach(Buffer.from(contents), 'data.bin', { mimeType: 'application/octet-stream' })
  await document.flush()
  return document
}

export async function withCompressedMetadata(
  words: string,
  filter: 'FlateDecode' | 'ASCIIHexDecode' = 'FlateDecode',
): Promise<PDFDocument> {
  const document = await PDFDocument.load(sample('form.pdf'))
  const dict = { Type: 'Metadata', Subtype: 'XML' }
  const metadata =
    filter === 'FlateDecode'
      ? document.context.flateStream(words, dict)
      : document.context.stream(`${Buffer.from(words).toString('hex')}>`, {
          ...dict,
          Filter: filter,
        })
  document.catalog.set(PDFName.of('Metadata'), document.context.register(metadata))
  return document
}

const LAST_BYTES = Array.from({ length: 256 }, (_, byte) => byte)
/** RC4 locks each byte for itself, so one of the 256 last bytes becomes a line end. */
export async function lockedStreamWithLineEnd(words: string) {
  const { protection } = await decryptDocument(sample('form-lock-rc4-128.pdf'), 'open')
  for (const last of LAST_BYTES) {
    const contents = Buffer.from([...Buffer.from(words), last])
    const document = await PDFDocument.load(sample('form.pdf'))
    const stream = document.context.stream(contents, { Type: 'Note' })
    document.catalog.set(PDFName.of('Note'), document.context.register(stream))
    encryptDocumentWithOriginalProtection(document, protection!)
    const written = Buffer.from(await document.save({ useObjectStreams: false })).toString('latin1')
    const end = written.indexOf('\nendstream', written.indexOf('/Type /Note'))
    if (written[end - 1] !== '\r') continue
    const file = written
      .replace(`/Type /Note\n/Length ${contents.length}`, '/Type /Note\n/Length 99 0 R')
      .replace(/\nxref\n/, `\n99 0 obj\n${contents.length}\nendobj\n\nxref\n`)
    return { file: Buffer.from(file, 'latin1'), contents }
  }
  throw new Error('no last byte becomes a line end')
}

/** PDF.js adds what is filled in to the end of the file, as Firefox does. */
export async function filledInByPdfJs(file: Uint8Array, password: string, value: string) {
  const loading = getDocument({ data: new Uint8Array(file), password, verbosity: 0 })
  try {
    const pdf = await loading.promise
    const annotations = await (await pdf.getPage(1)).getAnnotations()
    const field = annotations.find(({ fieldType }) => fieldType === 'Tx')
    pdf.annotationStorage.setValue(field.id, { value })
    return await pdf.saveDocument()
  } finally {
    await loading.destroy()
  }
}

const FPDF_REMOVE_SECURITY = 3
/** Chrome and other programs with PDFium take a lock off like this. */
export async function unlockedByAnotherProgram(file: Uint8Array, password: string) {
  const pdfium = (await loadPdfium()) as Awaited<ReturnType<typeof loadPdfium>> & {
    _FPDF_SaveAsCopy(document: number, writer: number, flags: number): number
  }
  const unlocking = Object.assign(Object.create(pdfium), {
    _PDFiumExt_SaveAsCopy: (document: number, writer: number) =>
      pdfium._FPDF_SaveAsCopy(document, writer, FPDF_REMOVE_SECURITY),
  })
  return withDocument(pdfium, file, async (document) => saveDoc(unlocking, document), password)
}

export async function streamOf(file: Uint8Array, is: (dict: PDFDict) => boolean) {
  const { context } = await PDFDocument.load(file)
  return context
    .enumerateIndirectObjects()
    .map(([, object]) => object)
    .find((object): object is PDFRawStream => object instanceof PDFRawStream && is(object.dict))
}
export const hasType = (type: string) => (dict: PDFDict) =>
  dict.get(PDFName.of('Type')) === PDFName.of(type)
