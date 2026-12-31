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

/** What a PDF says about its lock is the one part that a lock leaves readable. */
interface Lock {
  document: PDFContext
  encrypt: PDFDict
  fileId: PDFArray | undefined
}

const loaded = (bytes: Uint8Array) =>
  PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false })

const HEAD_OF_OBJECT = /^\s*\d+\s+\d+\s+obj\b/

function newestTrailer(bytes: Uint8Array, context: PDFContext): PDFDict | undefined {
  const file = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const textAt = (at: number) => file.toString('latin1', at, at + 40)
  const start = Number(/^startxref\s+(\d+)/.exec(textAt(file.lastIndexOf('startxref')))?.[1])
  if (Number.isNaN(start)) return undefined
  const head = HEAD_OF_OBJECT.exec(textAt(start))
  const at = head ? start + head[0].length : file.indexOf('trailer', start) + 'trailer'.length
  try {
    const found = PDFObjectParser.forBytes(bytes.subarray(at), context).parseObject()
    if (found instanceof PDFStream) return found.dict
    return found instanceof PDFDict ? found : undefined
  } catch {
    return undefined
  }
}

/** pdf-lib keeps the last trailer in the file, which is not the newest one in a file for fast web view. */
async function lockOf(bytes: Uint8Array): Promise<Lock | undefined> {
  const { context: document } = await loaded(bytes)
  const trailer = newestTrailer(bytes, document)
  const encrypt = document.lookup(trailer?.get(name('Encrypt')) ?? document.trailerInfo.Encrypt)
  const fileId = document.lookup(trailer?.get(name('ID')) ?? document.trailerInfo.ID)
  if (!(encrypt instanceof PDFDict)) return undefined
  return { document, encrypt, fileId: fileId instanceof PDFArray ? fileId : undefined }
}

export const isLocked = async (bytes: Uint8Array): Promise<boolean> =>
  (await lockOf(bytes)) !== undefined

const hexOf = (value: PDFObject): string => {
  if (value instanceof PDFHexString) return value.asString().replace(/\s/g, '')
  return value instanceof PDFString ? Buffer.from(value.asBytes()).toString('hex') : ''
}

/** GenOffice reads a lock only where and how most programs write it, and a small file with that lock has it so. */
function emptyPdfWith({ encrypt, fileId }: Lock): Uint8Array {
  const [id, idOfThisVersion = id] = fileId?.asArray().map(hexOf) ?? []
  return Buffer.from(
    [
      '%PDF-1.7',
      '1 0 obj <</Type /Catalog /Pages 2 0 R>> endobj',
      '2 0 obj <</Type /Pages /Kids [] /Count 0>> endobj',
      `3 0 obj ${encrypt} endobj`,
      `trailer <</Root 1 0 R /Size 4 /Encrypt 3 0 R ${id === undefined ? '' : `/ID [<${id}> <${idOfThisVersion}>]`}>>`,
      '%%EOF',
    ].join('\n'),
    'latin1',
  )
}

const filterOf = ({ encrypt }: Lock, kind: 'StmF' | 'StrF' | 'EFF') => encrypt.get(name(kind))

const isMetadata = (value: PDFObject | undefined): value is PDFRawStream =>
  value instanceof PDFRawStream && value.dict.get(name('Type')) === name('Metadata')
const HOW_IT_IS_COMPRESSED = [name('Filter'), name('DecodeParms')]

/** PDFium writes compressed metadata as it is, and leaves out how it is compressed. */
function sayWhatMetadataSays({ context }: PDFDocument, original: PDFContext): boolean {
  let hasChanged = false
  for (const [ref, stream] of context.enumerateIndirectObjects()) {
    const before = original.lookup(ref)
    if (!isMetadata(stream) || !isMetadata(before)) continue
    const filter = before.dict.get(name('Filter'))
    if (!filter || stream.dict.has(name('Filter')) || String(filter).includes('/Crypt')) continue
    for (const key of HOW_IT_IS_COMPRESSED) {
      const value = before.dict.get(key)
      if (value) stream.dict.set(key, value)
    }
    const contents = decodePDFRawStream(stream).decode()
    HOW_IT_IS_COMPRESSED.forEach((key) => stream.dict.delete(key))
    context.assign(ref, PDFRawStream.of(stream.dict, contents))
    hasChanged = true
  }
  return hasChanged
}

/** The cross-references of earlier versions stay in what PDFium writes, and still name the lock. */
function forgetFormerLock({ context }: PDFDocument): boolean {
  const isNamed = context.trailerInfo.Encrypt !== undefined
  context.trailerInfo.Encrypt = undefined
  return isNamed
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
  const lock = await lockOf(bytes)
  if (!lock) return genOffice.decryptDocument(bytes, password)
  const opened = await genOffice.decryptDocument(emptyPdfWith(lock), password)
  const attachments = filterOf(lock, 'EFF')
  if (attachments && attachments !== filterOf(lock, 'StmF'))
    throw new Error('the attachments of the document are locked in a way of their own')
  const rights = lock.encrypt.lookup(name('P'), PDFNumber).asNumber()
  const isOpenToPdfium = filterOf(lock, 'StmF') === filterOf(lock, 'StrF')
  const unlock = async () => {
    if (!isOpenToPdfium) return (await genOffice.decryptDocument(bytes, password)).bytes
    const unlocked = await unlockedByPdfium(bytes, password, load)
    const document = await loaded(unlocked)
    const changes = [forgetFormerLock(document), sayWhatMetadataSays(document, lock.document)]
    return changes.includes(true) ? document.save({ useObjectStreams: false }) : unlocked
  }
  const unlocked = await unlock()
  if (await isLocked(unlocked)) throw new Error('the document could not be unlocked')
  return {
    ...opened,
    bytes: unlocked,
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

/** The lock alone tells this, however large the document is. */
export async function isPasswordOfOwner(bytes: Uint8Array, password: string): Promise<boolean> {
  const lock = await lockOf(bytes)
  if (!lock) return false
  try {
    const opened = await genOffice.decryptDocument(emptyPdfWith(lock), password)
    return opened.unlockedAs === 'owner'
  } catch (error) {
    if (error instanceof genOffice.WrongPasswordError) return false
    throw error
  }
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
