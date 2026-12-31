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
    return {
      pages: pdf.numPages,
      kinds: (await page.getAnnotations()).map(({ subtype }) => subtype as string).sort(),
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

export async function withCompressedMetadata(words: string): Promise<PDFDocument> {
  const document = await PDFDocument.load(sample('form.pdf'))
  const metadata = document.context.flateStream(words, { Type: 'Metadata', Subtype: 'XML' })
  document.catalog.set(PDFName.of('Metadata'), document.context.register(metadata))
  return document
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
