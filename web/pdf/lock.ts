import {
  PDFArray,
  PDFContext,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFNumber,
  PDFObjectParser,
  PDFRawStream,
  PDFRef,
  PDFStream,
  PDFString,
  decodePDFRawStream,
  type PDFObject,
} from 'pdf-lib'
import * as genOffice from '../../apps/pdf/src/main/pdf-crypt'
import type { Pdfium } from '../../apps/pdf/src/main/text-edit'
import { isKeptWhole } from './password-length'

const pdfiumOfGenOffice = () => import('../../apps/pdf/src/main/text-edit')
export type LoadPdfium = () => Promise<Pdfium>

type PdfiumThatUnlocks = Pdfium & {
  _FPDF_SaveAsCopy(document: number, writer: number, flags: number): number
}
const FPDF_REMOVE_SECURITY = 3
/** ISO 32000-2, table 22. */
const MAY_MODIFY = 1 << 3

const name = (text: string) => PDFName.of(text)
const latin1 = ({ buffer, byteOffset, byteLength }: Uint8Array) =>
  Buffer.from(buffer, byteOffset, byteLength).toString('latin1')

/** What a PDF says about its lock is the one part that a lock leaves readable. */
interface Lock {
  encrypt: PDFDict
  fileId: PDFArray | undefined
}

function dictionaryAt(bytes: Uint8Array, at: number, context: PDFContext): PDFDict | undefined {
  try {
    const found = PDFObjectParser.forBytes(bytes.subarray(at), context).parseObject()
    if (found instanceof PDFStream) return found.dict
    return found instanceof PDFDict ? found : undefined
  } catch {
    return undefined
  }
}

const HEAD_OF_OBJECT = /^\s*\d+\s+\d+\s+obj\b/

function newestTrailer(bytes: Uint8Array, text: string, context: PDFContext): PDFDict | undefined {
  const start = Number(/^startxref\s+(\d+)/.exec(text.slice(text.lastIndexOf('startxref')))?.[1])
  const head = HEAD_OF_OBJECT.exec(text.slice(start, start + 40))
  if (head) return dictionaryAt(bytes, start + head[0].length, context)
  const next = text.indexOf('trailer', start)
  const at = next < 0 ? text.lastIndexOf('trailer') : next
  return at < 0 ? undefined : dictionaryAt(bytes, at + 'trailer'.length, context)
}

function lockOf(bytes: Uint8Array): Lock | undefined {
  const text = latin1(bytes)
  const context = PDFContext.create()
  const find = (value: PDFObject | undefined) => {
    if (!(value instanceof PDFRef)) return value
    const heads = text.matchAll(
      new RegExp(`(?<!\\d)${value.objectNumber}\\s+${value.generationNumber}\\s+obj\\b`, 'g'),
    )
    const last = [...heads].at(-1)
    return last && dictionaryAt(bytes, last.index + last[0].length, context)
  }
  const trailer = newestTrailer(bytes, text, context)
  const encrypt = find(trailer?.get(name('Encrypt')))
  const fileId = trailer?.get(name('ID'))
  if (!(encrypt instanceof PDFDict)) return undefined
  return { encrypt, fileId: fileId instanceof PDFArray ? fileId : undefined }
}

export const isLocked = (bytes: Uint8Array): boolean => lockOf(bytes) !== undefined

function written(value: PDFObject): string {
  if (value instanceof PDFString || value instanceof PDFHexString)
    return `<${Buffer.from(value.asBytes()).toString('hex')}>`
  if (value instanceof PDFArray) return `[${value.asArray().map(written).join('')}]`
  if (value instanceof PDFDict)
    return `<<${value
      .entries()
      .map(([key, entry]) => `${key} ${written(entry)}`)
      .join(' ')}>>`
  return String(value)
}

/** GenOffice reads a lock only where most programs write it, and a small file with that lock has it there. */
const emptyPdfWith = ({ encrypt, fileId }: Lock): Uint8Array =>
  Buffer.from(
    [
      '%PDF-1.7',
      '1 0 obj <</Type /Catalog /Pages 2 0 R>> endobj',
      '2 0 obj <</Type /Pages /Kids [] /Count 0>> endobj',
      `3 0 obj ${written(encrypt)} endobj`,
      `trailer <</Root 1 0 R /Size 4 /Encrypt 3 0 R ${fileId ? `/ID ${written(fileId)}` : ''}>>`,
      '%%EOF',
    ].join('\n'),
  )

const filterOf = ({ encrypt }: Lock, kind: 'StmF' | 'StrF' | 'EFF') => encrypt.get(name(kind))

const isDeflatedWithoutSayingSo = (value: PDFObject): value is PDFRawStream =>
  value instanceof PDFRawStream &&
  value.dict.get(name('Type')) === name('Metadata') &&
  !value.dict.has(name('Filter')) &&
  value.contents[0] === 'x'.charCodeAt(0)
const DEFLATED_METADATA = /<<(?![^<>]*\/Filter)[^<>]*\/Type\s*\/Metadata\b[^<>]*>>\s*stream\r?\nx/

/** PDFium writes compressed metadata as it is, and leaves out that it is compressed. */
async function withReadableMetadata(bytes: Uint8Array): Promise<Uint8Array> {
  if (!DEFLATED_METADATA.test(latin1(bytes))) return bytes
  const document = await PDFDocument.load(bytes, { updateMetadata: false })
  for (const [ref, value] of document.context.enumerateIndirectObjects()) {
    if (!isDeflatedWithoutSayingSo(value)) continue
    value.dict.set(name('Filter'), name('FlateDecode'))
    const contents = decodePDFRawStream(value).decode()
    value.dict.delete(name('Filter'))
    document.context.assign(ref, PDFRawStream.of(value.dict, contents))
  }
  return document.save({ useObjectStreams: false })
}

async function unlockedByPdfium(
  bytes: Uint8Array,
  password: string,
  load: LoadPdfium,
): Promise<Uint8Array> {
  const { chainPdfium, saveDoc, withDocument } = await pdfiumOfGenOffice()
  return chainPdfium(async () => {
    const pdfium = (await load()) as PdfiumThatUnlocks
    const unlocking: Pdfium = Object.assign(Object.create(pdfium) as Pdfium, {
      _PDFiumExt_SaveAsCopy: (document: number, writer: number) =>
        pdfium._FPDF_SaveAsCopy(document, writer, FPDF_REMOVE_SECURITY),
    })
    return withDocument(pdfium, bytes, async (document) => saveDoc(unlocking, document), password)
  })
}

/**
 * GenOffice finds the key and the rights. The contents come from PDFium, which reads a stream by its length:
 * GenOffice looks for its end, and takes the last byte of an encrypted stream for a line end when it looks like one.
 */
export async function decryptDocument(
  bytes: Uint8Array,
  password: string,
  load: LoadPdfium = async () => (await pdfiumOfGenOffice()).loadPdfium(),
): Promise<genOffice.DecryptedPdf> {
  const lock = lockOf(bytes)
  if (!lock) return genOffice.decryptDocument(bytes, password)
  const opened = await genOffice.decryptDocument(emptyPdfWith(lock), password)
  const attachments = filterOf(lock, 'EFF')
  if (attachments && attachments !== filterOf(lock, 'StmF'))
    throw new Error('the attachments of the document are locked in a way of their own')
  const rights = lock.encrypt.lookup(name('P'), PDFNumber).asNumber()
  const isOpenToPdfium = filterOf(lock, 'StmF') === filterOf(lock, 'StrF')
  return {
    ...opened,
    bytes: isOpenToPdfium
      ? await withReadableMetadata(await unlockedByPdfium(bytes, password, load))
      : (await genOffice.decryptDocument(bytes, password)).bytes,
    permissions: { ...opened.permissions, modifying: (rights & MAY_MODIFY) !== 0 },
  }
}

export function encryptDocument(document: PDFDocument, protection: genOffice.PdfProtection): void {
  const { userPassword, ownerPassword = userPassword } = protection
  if (!isKeptWhole(userPassword) || !isKeptWhole(ownerPassword))
    throw new Error('the password is too long for a PDF')
  genOffice.encryptDocument(document, protection)
}

/** The key of an older lock is made from the ID of the file, or from its absence. */
export function encryptDocumentWithOriginalProtection(
  document: PDFDocument,
  protection: genOffice.OriginalProtection,
): void {
  genOffice.encryptDocumentWithOriginalProtection(document, protection)
  if (protection.fileId.length === 0) document.context.trailerInfo.ID = undefined
}

/** Locks a file that was made from an unlocked one with the same passwords and rights. */
export async function lockAgain(
  bytes: Uint8Array,
  protection: genOffice.OriginalProtection,
): Promise<Uint8Array> {
  const document = await PDFDocument.load(bytes, { updateMetadata: false })
  encryptDocumentWithOriginalProtection(document, protection)
  return document.save({ useObjectStreams: false })
}
