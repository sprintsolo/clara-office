import { copyFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { PDFName, decodePDFRawStream } from 'pdf-lib'
import { expect, test, vi } from 'vitest'
import { decryptDocument, encryptDocument } from '../../apps/pdf/src/main/pdf-crypt'
import { readPdfText } from '../../apps/pdf/src/main/read-text'
import {
  applySaveRequest,
  cropPagesIn,
  editPdfFile,
  extractPagesBytes,
  mergePagesBytes,
  mergePdfBytes,
  setPageSizeIn,
  splitPagesBytes,
  splitPdfBytes,
} from '../../apps/pdf/src/main/save-pdf'
import { listPageImages } from '../../apps/pdf/src/main/image-edit'
import {
  loadPdfium,
  saveDoc,
  validateTextEdits,
  verifyTextEdits,
  withDocument,
} from '../../apps/pdf/src/main/text-edit'
import {
  edited,
  everythingAllowed,
  hasType,
  lockedStreamWithLineEnd,
  readWith,
  REFUSED,
  sample,
  streamOf,
  withAttachment,
  withCompressedMetadata,
} from './locked-pdfs'

const OPEN = { userPassword: 'open' }
const saveAs = (file: Uint8Array) =>
  applySaveRequest(
    file,
    edited({
      decryption: OPEN,
      encryption: { ...OPEN, ownerPassword: 'open', permissions: everythingAllowed },
      protectionDirty: false,
    }),
  )

test('GenOffice saves no edit of a PDF whose trailer has the lock itself', async () => {
  const file = sample('form-lock-aes-256.pdf')
  expect(await readWith(file)).toBe(REFUSED)
  await expect(saveAs(file)).rejects.toThrow('encrypted')
})

test('GenOffice saves a locked PDF without an ID so that no password opens it', async () => {
  const { bytes } = await saveAs(sample('form-lock-without-id.pdf'))
  for (const password of [undefined, 'open', 'owner'])
    expect(await readWith(bytes, password)).toBe(REFUSED)
})

test('GenOffice does not unlock a PDF with an attachment that it has saved', async () => {
  const document = await withAttachment('the attached bytes\n')
  encryptDocument(document, { ...OPEN, permissions: everythingAllowed })
  const file = await document.save({ useObjectStreams: false })
  await expect(decryptDocument(file, 'open')).rejects.toThrow('could not decrypt stream')
})

test('GenOffice cuts the end of a locked stream whose length is written elsewhere', async () => {
  const { file, contents } = await lockedStreamWithLineEnd('the words of a note')
  const { bytes } = await decryptDocument(file, 'open')
  const note = await streamOf(bytes, hasType('Note'))
  expect(Buffer.from(decodePDFRawStream(note!).decode())).toEqual(contents.subarray(0, -1))
})

test('GenOffice makes no new file from the pages of a locked PDF', async () => {
  const file = sample('form-locked.pdf')
  const sheets = { perSheet: 2, direction: 'horizontal', separator: false } as const
  await expect(extractPagesBytes(file, [0])).rejects.toThrow('encrypted')
  await expect(splitPdfBytes(file, 1)).rejects.toThrow('encrypted')
  await expect(mergePdfBytes(file, [sample('form.pdf')])).rejects.toThrow('encrypted')
  await expect(mergePagesBytes(file, sheets)).rejects.toThrow('encrypted')
  await expect(splitPagesBytes(file, 2)).rejects.toThrow('encrypted')
})

test('GenOffice changes no page of a locked PDF at once', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'pdf-lock-'))
  const path = join(folder, 'locked.pdf')
  copyFileSync(fileURLToPath(new URL('samples/form-locked.pdf', import.meta.url)), path)
  try {
    await expect(editPdfFile(path, (pdf) => setPageSizeIn(pdf, 420, 595))).rejects.toThrow(
      'encrypted',
    )
    const half = { l: 0, t: 0, r: 1, b: 0.5 }
    await expect(editPdfFile(path, (pdf) => cropPagesIn(pdf, [0], half))).rejects.toThrow(
      'encrypted',
    )
    expect(new Uint8Array(readFileSync(path))).toEqual(sample('form-locked.pdf'))
  } finally {
    rmSync(folder, { recursive: true })
  }
})

test('GenOffice cannot compare with a locked PDF', async () => {
  await expect(readPdfText(sample('form-locked.pdf'))).rejects.toThrow('could not load')
})

test('GenOffice opens no locked PDF for printing', async () => {
  vi.stubGlobal('document', { baseURI: import.meta.url })
  const { openPdfFile } = await import('../../apps/pdf/src/renderer/open-document')
  vi.unstubAllGlobals()
  const file = sample('form-locked.pdf')
  const readFileChunk = async (_path: string, start: number, end: number) => ({
    data: file.slice(start, end),
    fileSize: file.length,
    mtimeMs: 0,
  })
  await expect(openPdfFile({ readFileChunk }, '')).rejects.toThrow('No password given')
})

test('GenOffice finds no pictures and checks no text in a locked PDF', async () => {
  const file = sample('form-locked.pdf')
  await expect(listPageImages(file)).rejects.toThrow('could not load')
  await expect(validateTextEdits(file, [])).rejects.toThrow('could not load')
})

test('GenOffice cannot check its own save of a PDF whose texts are not locked', async () => {
  const { bytes } = await saveAs(sample('form-lock-except-texts.pdf'))
  await expect(verifyTextEdits(bytes, [], 'open')).rejects.toThrow('could not load')
})

test('GenOffice writes compressed metadata without saying that it is compressed', async () => {
  const file = await (await withCompressedMetadata('words '.repeat(50))).save()
  const pdfium = await loadPdfium()
  const written = await withDocument(pdfium, file, async (document) => saveDoc(pdfium, document))
  const metadata = await streamOf(written, hasType('Metadata'))
  expect(metadata!.dict.has(PDFName.of('Filter'))).toBe(false)
  expect(Buffer.from(metadata!.contents).toString()).not.toContain('words')
})
