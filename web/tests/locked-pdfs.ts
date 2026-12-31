import { readFileSync } from 'node:fs'
import { PDFDict, PDFDocument, PDFName, PDFRawStream } from 'pdf-lib'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import type { SavePdfRequest } from '../../apps/pdf/src/shared/ipc'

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

/** What PDF.js reads with a password: the name of its error, or the comments and the text. */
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

export async function streamOf(file: Uint8Array, is: (dict: PDFDict) => boolean) {
  const { context } = await PDFDocument.load(file)
  return context
    .enumerateIndirectObjects()
    .map(([, object]) => object)
    .find((object): object is PDFRawStream => object instanceof PDFRawStream && is(object.dict))
}
export const hasType = (type: string) => (dict: PDFDict) =>
  dict.get(PDFName.of('Type')) === PDFName.of(type)
