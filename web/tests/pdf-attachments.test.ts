import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PDFDocument } from 'pdf-lib'
import { expect, test } from 'vitest'
import { openFileBackedDocument } from '../../apps/pdf/src/main/file-backed-document'
import { UnsupportedPdfStructure } from '../../apps/pdf/src/main/pdf-file-reader'
import { applyAttachments } from '../pdf/attachments'
import { issue, PERSON } from './certificates'
import { contract, signedBy } from './signed-pdfs'

const base64 = (text: string) => Buffer.from(text).toString('base64')
const QUOTE = { name: '견적서.txt', bytesBase64: base64('three million won') }
const PLAN = { name: 'plan.txt', bytesBase64: base64('from May to June') }

const withBoth = () => contract((pdf) => applyAttachments(pdf, { add: [QUOTE, PLAN] }))
const load = (bytes: Uint8Array) => PDFDocument.load(bytes, { updateMetadata: false })
async function withoutQuote(bytes: Uint8Array): Promise<Buffer> {
  const pdf = await load(bytes)
  applyAttachments(pdf, { remove: [QUOTE.name] })
  return Buffer.from(await pdf.save({ useObjectStreams: false }))
}
const objectsIn = async (bytes: Uint8Array) =>
  (await load(bytes)).context.enumerateIndirectObjects().length

test('a removed file leaves the PDF, and everything else stays', async () => {
  const before = await withBoth()
  const after = await withoutQuote(before)
  expect(Buffer.from(before).includes('three million won')).toBe(true)
  expect(after.includes('three million won')).toBe(false)
  expect(after.includes('from May to June')).toBe(true)
  expect(await objectsIn(after)).toBe((await objectsIn(before)) - 2)
})

test('a file is not removed by writing behind the bytes that hold it', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'pdf-attachments-'))
  const path = join(folder, 'contract.pdf')
  writeFileSync(path, await withBoth())
  const document = openFileBackedDocument(path)
  try {
    const remove = () => applyAttachments(document.doc, { remove: [QUOTE.name] })
    expect(remove).toThrow(UnsupportedPdfStructure)
  } finally {
    document.close()
    rmSync(folder, { recursive: true })
  }
})

test('the objects of a signed PDF stay, because the signature covers them', async () => {
  const signed = await signedBy(issue('Alice', null, PERSON), withBoth())
  expect((await withoutQuote(signed)).includes('three million won')).toBe(true)
})
