import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFInvalidObject,
  PDFName,
  PDFRef,
  PDFStream,
} from 'pdf-lib'
import { expect, test } from 'vitest'
import {
  openFileBackedDocument,
  type FileBackedDocument,
} from '../../apps/pdf/src/main/file-backed-document'
import { UnsupportedPdfStructure } from '../../apps/pdf/src/main/pdf-file-reader'
import { withoutSignatures } from '../apps/pdf-pages'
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
  (await load(bytes)).context.enumerateIndirectObjects().map(([ref, object]) => `${ref} ${object}`)

test('a removed file leaves the PDF, and everything else stays', async () => {
  const before = await withBoth()
  const after = await withoutQuote(before)
  expect(Buffer.from(before).includes('three million won')).toBe(true)
  expect(after.includes('three million won')).toBe(false)
  expect(after.includes('from May to June')).toBe(true)
  const [old, left] = [await objectsIn(before), await objectsIn(after)]
  const holding = (text: string) => expect.stringContaining(text) as string
  expect(old.filter((each) => !left.includes(each))).toEqual([
    holding('three million won'),
    holding(PDFHexString.fromText(QUOTE.name).toString()),
    holding('/Names ['),
  ])
  expect(left.filter((each) => !old.includes(each))).toEqual([holding('/Names [')])
})

function pictureOn(pdf: PDFDocument): PDFDict {
  const pictures = pdf.getPage(0).node.Resources()!.lookup(PDFName.of('XObject'), PDFDict)
  const seal = PDFName.of('Seal')
  if (!pictures.has(seal)) {
    const empty = pdf.context.stream('', { Subtype: 'Form', BBox: [0, 0, 1, 1] })
    pictures.set(seal, pdf.context.register(empty))
  }
  return pictures.lookup(seal, PDFStream).dict
}
function commentOn(pdf: PDFDocument): PDFDict {
  const annotations = pdf.getPage(0).node.Annots()!
  const written = () => annotations.asArray().find((each) => each instanceof PDFDict)
  if (!written()) annotations.push(pdf.context.obj({ Type: 'Annot', Subtype: 'Text' }))
  return written() as PDFDict
}
function tagIn({ catalog, context }: PDFDocument): PDFDict {
  const tags = PDFName.of('StructTreeRoot')
  const numberInUseAgain = PDFRef.of(900, 1)
  if (!catalog.has(tags)) {
    context.assign(numberInUseAgain, context.obj({ Type: 'StructElem', S: 'P' }))
    catalog.set(tags, context.obj({ Type: 'StructTreeRoot', K: numberInUseAgain }))
  }
  return catalog.lookup(tags, PDFDict).lookup(PDFName.of('K'), PDFDict)
}
const OWNERS = [
  ['the document names it', (pdf: PDFDocument) => pdf.catalog],
  ['a page names it', (pdf: PDFDocument) => pdf.getPage(0).node],
  ['a picture names it', pictureOn],
  ['a comment that is written into its page names it', commentOn],
  ['a tag whose number was in use before names it', tagIn],
] as const
type Owner = (typeof OWNERS)[number][1]
const invoice = (ownerIn: Owner) =>
  contract((pdf) => {
    applyAttachments(pdf, { add: [QUOTE, PLAN] })
    const specs = pdf.context
      .enumerateIndirectObjects()
      .filter(([, object]) => object instanceof PDFDict && object.has(PDFName.of('EF')))
    ownerIn(pdf).set(PDFName.of('AF'), pdf.context.obj(specs.map(([ref]) => ref)))
  })

test.each(OWNERS)(
  'a removed file leaves the PDF also when %s as belonging to it',
  async (_, ownerIn) => {
    const after = await withoutQuote(await invoice(ownerIn))
    expect(after.includes('three million won')).toBe(false)
    const belonging = ownerIn(await load(after)).lookup(PDFName.of('AF'), PDFArray)
    expect(belonging.size()).toBe(1)
    expect(belonging.lookup(0, PDFDict).get(PDFName.of('F'))).toEqual(
      PDFHexString.fromText(PLAN.name),
    )
  },
)

test('what an object that pdf-lib cannot read refers to stays', async () => {
  const before = await contract((pdf) => {
    applyAttachments(pdf, { add: [QUOTE] })
    const picture = pdf.context.register(pdf.context.stream('the picture'))
    const unreadable = Buffer.from(`<< /StemV --5 /Picture ${picture} >>`)
    const place = pdf.context.register(PDFInvalidObject.of(unreadable))
    pdf.catalog.set(PDFName.of('Unreadable'), place)
  })
  const after = await withoutQuote(before)
  expect(after.includes('three million won')).toBe(false)
  expect(after.includes('/StemV --5')).toBe(true)
  expect(after.includes('the picture')).toBe(true)
})

test('the identifier of the PDF stays when it is an object of its own', async () => {
  const before = await contract((pdf) => {
    applyAttachments(pdf, { add: [QUOTE] })
    const identifier = pdf.context.obj([PDFHexString.of('AB01'), PDFHexString.of('CD02')])
    pdf.context.trailerInfo.ID = pdf.context.register(identifier)
  })
  const { context } = await load(await withoutQuote(before))
  expect(String(context.lookup(context.trailerInfo.ID))).toBe('[ <AB01> <CD02> ]')
})

test('a file is removed from a PDF with a very long list', async () => {
  const before = await contract((pdf) => {
    applyAttachments(pdf, { add: [QUOTE] })
    pdf.catalog.set(PDFName.of('Long'), pdf.context.obj(Array.from({ length: 200_000 }, () => 0)))
  })
  expect((await withoutQuote(before)).includes('three million won')).toBe(false)
})

async function readingObjectByObject(
  file: Uint8Array,
  check: (document: FileBackedDocument) => void,
): Promise<void> {
  const folder = mkdtempSync(join(tmpdir(), 'pdf-attachments-'))
  const path = join(folder, 'contract.pdf')
  writeFileSync(path, file)
  const document = openFileBackedDocument(path)
  try {
    check(document)
  } finally {
    document.close()
    rmSync(folder, { recursive: true })
  }
}

test('a file is not removed by writing behind the bytes that hold it', async () => {
  await readingObjectByObject(await withBoth(), ({ doc }) => {
    const remove = () => applyAttachments(doc, { remove: [QUOTE.name] })
    expect(remove).toThrow(UnsupportedPdfStructure)
  })
})

test('the objects of a signed PDF stay, because the signature covers them', async () => {
  const signed = await signedBy(issue('Alice', null, PERSON), withBoth())
  expect((await withoutQuote(signed)).includes('three million won')).toBe(true)
})

test.each(OWNERS)(
  'a file that was removed from a signed PDF goes later with the signature, also when %s as belonging to it',
  async (_, ownerIn) => {
    const signed = await signedBy(issue('Alice', null, PERSON), invoice(ownerIn))
    const unsigned = await withoutSignatures('save', await withoutQuote(signed))
    expect(Buffer.from(unsigned).includes('three million won')).toBe(false)
    expect(Buffer.from(unsigned).includes('from May to June')).toBe(true)
  },
)

test.each(OWNERS)(
  'what is written behind a signed PDF does not name a removed file any more when %s',
  async (_, ownerIn) => {
    const signed = await signedBy(issue('Alice', null, PERSON), invoice(ownerIn))
    await readingObjectByObject(signed, ({ doc, changes }) => {
      applyAttachments(doc, { remove: [QUOTE.name] })
      const changed = changes().filter(({ object }) => String(object).includes('/AF ['))
      expect(changed).toHaveLength(1)
      const { objectNumber, generationNumber } = changed[0]!.ref
      expect(signed.includes(`\n${objectNumber} ${generationNumber} obj\n`)).toBe(true)
      expect(ownerIn(doc).lookup(PDFName.of('AF'), PDFArray).size()).toBe(1)
    })
  },
)
