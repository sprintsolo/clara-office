import {
  PDFArray,
  PDFContext,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFNull,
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
const loadPdfiumOfGenOffice: LoadPdfium = async () => (await pdfiumOfGenOffice()).loadPdfium()

type PdfiumThatUnlocks = Pdfium & {
  _FPDF_SaveAsCopy(document: number, writer: number, flags: number): number
}
const FPDF_REMOVE_SECURITY = 3
/** ISO 32000-2, table 22. */
const MAY_PRINT = 1 << 2
const MAY_MODIFY = 1 << 3

const name = (text: string) => PDFName.of(text)

interface Lock {
  document: PDFContext
  encrypt: PDFDict
  fileId: PDFArray | undefined
}

const loaded = (bytes: Uint8Array) =>
  PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false })

const HEAD_OF_OBJECT = /^\s*\d+\s+\d+\s+obj\b/

const WHERE_A_PDF_MAY_BEGIN = 1024

function dictAt(at: number, file: Buffer, context: PDFContext): PDFDict | undefined {
  const head = HEAD_OF_OBJECT.exec(file.toString('latin1', at, at + 40))
  const start = head ? at + head[0].length : file.indexOf('trailer', at) + 'trailer'.length
  try {
    const found = PDFObjectParser.forBytes(file.subarray(start), context).parseObject()
    if (found instanceof PDFStream) return found.dict
    return found instanceof PDFDict ? found : undefined
  } catch {
    return undefined
  }
}

/** Newest first. Places in a PDF count from `%PDF-`, before which a file may have other bytes. */
function trailersOf(bytes: Uint8Array, context: PDFContext): PDFDict[] {
  const file = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const last = file.lastIndexOf('startxref')
  const before = Math.max(0, file.subarray(0, WHERE_A_PDF_MAY_BEGIN).indexOf('%PDF-'))
  const trailers = new Map<number, PDFDict>()
  let named = Number(/^startxref\s+(\d+)/.exec(file.toString('latin1', last, last + 40))?.[1])
  while (!Number.isNaN(named) && !trailers.has(named)) {
    const trailer = [named, before + named]
      .map((at) => dictAt(at, file, context))
      .find((dict) => dict?.has(name('Size')))
    if (!trailer) break
    trailers.set(named, trailer)
    const previous = trailer.get(name('Prev'))
    named = previous instanceof PDFNumber ? previous.asNumber() : NaN
  }
  return [...trailers.values()]
}

const hexOf = (value: PDFObject): string => {
  if (value instanceof PDFHexString) return value.asString().replace(/\s/g, '')
  return value instanceof PDFString ? Buffer.from(value.asBytes()).toString('hex') : ''
}

/** A lock may name objects of the document, which a small file with that lock does not have. */
function inOnePiece(value: PDFObject, document: PDFContext): PDFObject {
  if (value instanceof PDFRef) {
    const named = document.lookup(value)
    return named ? inOnePiece(named, document) : PDFNull
  }
  if (value instanceof PDFString) return PDFHexString.of(hexOf(value))
  if (!(value instanceof PDFDict)) return value
  const whole = PDFDict.withContext(document)
  for (const [key, part] of value.entries()) whole.set(key, inOnePiece(part, document))
  return whole
}

/** pdf-lib keeps the last trailer in the file, which is not the newest one in a file for fast web view. */
async function lockOf(bytes: Uint8Array): Promise<Lock | 'none' | 'not found'> {
  const { context: document } = await loaded(bytes)
  const trailers = trailersOf(bytes, document)
  const { Encrypt, ID } = document.trailerInfo
  const namedIn = (key: 'Encrypt' | 'ID') =>
    trailers.find((trailer) => trailer.has(name(key)))?.get(name(key))
  const areAllRead = trailers.at(-1)?.has(name('Prev')) === false
  const encrypt = document.lookup(namedIn('Encrypt') ?? (areAllRead ? undefined : Encrypt))
  const fileId = document.lookup(namedIn('ID') ?? ID)
  if (!(encrypt instanceof PDFDict)) return areAllRead && !encrypt ? 'none' : 'not found'
  const whole = inOnePiece(encrypt, document) as PDFDict
  return { document, encrypt: whole, fileId: fileId instanceof PDFArray ? fileId : undefined }
}

export const isLocked = async (bytes: Uint8Array): Promise<boolean> =>
  typeof (await lockOf(bytes)) === 'object'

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
    const filter = before.dict.lookup(name('Filter'))
    if (!filter || stream.dict.has(name('Filter')) || String(filter).includes('/Crypt')) continue
    hasChanged = true
    for (const key of HOW_IT_IS_COMPRESSED) {
      const value = before.dict.lookup(key)
      if (value) stream.dict.set(key, value)
    }
    if (String(stream.dict.get(name('DecodeParms'))).includes('/Predictor')) continue
    const contents = decodePDFRawStream(stream).decode()
    HOW_IT_IS_COMPRESSED.forEach((key) => stream.dict.delete(key))
    context.assign(ref, PDFRawStream.of(stream.dict, contents))
  }
  return hasChanged
}

/** The cross-references of earlier versions stay in what PDFium writes, and still name the lock. */
function forgetFormerLock({ context }: PDFDocument): boolean {
  const isNamed = context.trailerInfo.Encrypt !== undefined
  context.trailerInfo.Encrypt = undefined
  return isNamed
}

/**
 * PDFium reads a stream by its length. GenOffice looks for the words around it: it takes the end of a type such as
 * `application/octet-stream` for the start, and a last byte that looks like a line end for no part of the stream when
 * the length is written elsewhere.
 */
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

/** PDFium refuses a lock that treats texts and streams differently. */
const isKnownToPdfium = (lock: Lock) => filterOf(lock, 'StmF') === filterOf(lock, 'StrF')

async function contentsWithoutLock(
  bytes: Uint8Array,
  password: string,
  lock: Lock,
  load: LoadPdfium,
): Promise<Uint8Array> {
  if (!isKnownToPdfium(lock)) return (await genOffice.decryptDocument(bytes, password)).bytes
  const unlocked = await unlockedByPdfium(bytes, password, load)
  const document = await loaded(unlocked)
  const changes = [forgetFormerLock(document), sayWhatMetadataSays(document, lock.document)]
  return changes.includes(true) ? document.save({ useObjectStreams: false }) : unlocked
}

const openLock = (lock: Lock, password: string) =>
  genOffice.decryptDocument(emptyPdfWith(lock), password)

const EVERY_RIGHT = -1
const unlockedAlready = (bytes: Uint8Array): genOffice.DecryptedPdf => ({
  bytes,
  permissions: genOffice.permissionsFromP(EVERY_RIGHT),
  neededPassword: false,
  unlockedAs: 'user',
})

export async function decryptDocument(
  bytes: Uint8Array,
  password: string,
  load = loadPdfiumOfGenOffice,
): Promise<genOffice.DecryptedPdf> {
  const lock = await lockOf(bytes)
  if (lock === 'not found') return genOffice.decryptDocument(bytes, password)
  if (lock === 'none') return unlockedAlready(bytes)
  const opened = await openLock(lock, password)
  const attachments = filterOf(lock, 'EFF')
  if (attachments && attachments !== filterOf(lock, 'StmF'))
    throw new Error('the attachments of the document are locked in a way of their own')
  const unlocked = await contentsWithoutLock(bytes, password, lock, load)
  if (await isLocked(unlocked)) throw new Error('the document could not be unlocked')
  const rights = lock.encrypt.lookup(name('P'), PDFNumber).asNumber()
  return {
    ...opened,
    bytes: unlocked,
    permissions: {
      ...opened.permissions,
      printing: (rights & MAY_PRINT) !== 0,
      modifying: (rights & MAY_MODIFY) !== 0,
    },
  }
}

/** Without its lock when PDFium refuses that lock, and as it is otherwise. */
export async function asPdfiumTakesIt(
  bytes: Uint8Array,
  password: string | undefined,
  load = loadPdfiumOfGenOffice,
): Promise<Uint8Array> {
  if (password === undefined) return bytes
  const lock = await lockOf(bytes)
  if (typeof lock !== 'object' || isKnownToPdfium(lock)) return bytes
  return (await decryptDocument(bytes, password, load)).bytes
}

export function encryptDocument(document: PDFDocument, protection: genOffice.PdfProtection): void {
  const { userPassword, ownerPassword = userPassword } = protection
  if (!isKeptWhole(userPassword) || !isKeptWhole(ownerPassword))
    throw new Error('the password is too long for a PDF')
  genOffice.encryptDocument(document, protection)
}

export async function assertOpensWith(
  password: string,
  bytes: Uint8Array,
  load = loadPdfiumOfGenOffice,
): Promise<void> {
  const lock = await lockOf(bytes)
  if (typeof lock !== 'object') throw new Error('the file that was to be locked has no lock')
  if (!isKnownToPdfium(lock)) return void (await genOffice.decryptDocument(bytes, password))
  const { chainPdfium, withDocument } = await pdfiumOfGenOffice()
  await chainPdfium(async () => withDocument(await load(), bytes, async () => {}, password))
}

/** The key of an older lock is made from the ID of the file, or from its absence. */
export function encryptDocumentWithOriginalProtection(
  document: PDFDocument,
  protection: genOffice.OriginalProtection,
): void {
  genOffice.encryptDocumentWithOriginalProtection(document, protection)
  if (protection.fileId.length === 0) document.context.trailerInfo.ID = undefined
}

export async function isPasswordOfOwner(bytes: Uint8Array, password: string): Promise<boolean> {
  const lock = await lockOf(bytes)
  if (typeof lock !== 'object') return false
  try {
    return (await openLock(lock, password)).unlockedAs === 'owner'
  } catch (error) {
    if (error instanceof genOffice.WrongPasswordError) return false
    throw error
  }
}

export async function lockAgain(
  bytes: Uint8Array,
  protection: genOffice.OriginalProtection,
): Promise<Uint8Array> {
  const document = await PDFDocument.load(bytes, { updateMetadata: false })
  encryptDocumentWithOriginalProtection(document, protection)
  return document.save({ useObjectStreams: false })
}
