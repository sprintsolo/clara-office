import { readFile } from 'node:fs/promises'
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFNull,
  PDFNumber,
  PDFRef,
  PDFString,
} from 'pdf-lib'
import type { PDFObject } from 'pdf-lib'
import { scanFile } from '../../apps/pdf/src/main/file-scan'
import {
  collectSignatureFields as collectReadableFields,
  describeCertificate,
  verifyOne,
} from '../../apps/pdf/src/main/pdf-signatures'
import type { PdfSignatureInfo, PdfSignatureProblem } from '../../apps/pdf/src/shared/ipc'
import { isWithinItsDates, pathToTrustedRoot } from './certificate-chain'
import { inDer, readSignedData } from './signed-data'
import { TRUSTED_ROOTS } from './trusted-roots'

export { describeCertificate, mayCarrySignature } from '../../apps/pdf/src/main/pdf-signatures'

type SignatureField = ReturnType<typeof collectReadableFields>[number]

/** A name may have any of its letters as `#` and two hexadecimal digits (ISO 32000-1, 7.3.5). */
const nameThatBegins = (letters: string): string =>
  `/${Array.from(letters, (letter) => {
    const code = letter.charCodeAt(0).toString(16)
    return `(?:${letter.replace('.', '\\.')}|#${code.replace(/[a-f]/, (digit) => `[${digit}${digit.toUpperCase()}]`)})`
  }).join('')}`
const BYTE_RANGE = 'ByteRange'
const NAMES = [BYTE_RANGE, 'Adobe.PPK', 'adbe.', 'ETSI.', 'DocTimeStamp']
const MARKER = new RegExp([...NAMES.map(nameThatBegins), '/Sig(?![A-Za-z])'].join('|'))
const LONGEST_MARKER = 1 + 3 * Math.max(...NAMES.map((name) => name.length))
const LETTERS = new TextDecoder('latin1')
const isMarked = (bytes: Buffer): boolean => MARKER.test(LETTERS.decode(bytes))

const CHECKED_METHODS = new Set(['adbe.pkcs7.detached', 'ETSI.CAdES.detached'])

const at = (dict: PDFDict, key: string): PDFObject | undefined => dict.lookup(PDFName.of(key))
const dictAt = (dict: PDFDict, key: string): PDFDict | undefined => {
  const value = at(dict, key)
  return value instanceof PDFDict ? value : undefined
}
const itemsAt = (dict: PDFDict, key: string): PDFObject[] => {
  const value = at(dict, key)
  return value instanceof PDFArray ? value.asArray() : []
}
const textAt = (dict: PDFDict, key: string): string => {
  const value = at(dict, key)
  return value instanceof PDFString || value instanceof PDFHexString ? value.decodeText() : ''
}

const looksSigned = (value: PDFObject | undefined): boolean =>
  value instanceof PDFDict &&
  (value.has(PDFName.of('ByteRange')) ||
    (value.has(PDFName.of('SubFilter')) && value.has(PDFName.of('Contents'))))

function topOf(widget: PDFDict): PDFDict {
  const passed = new Set([widget])
  let top = widget
  for (let up = dictAt(top, 'Parent'); up && !passed.has(up); up = dictAt(top, 'Parent')) {
    passed.add(up)
    top = up
  }
  return top
}

interface PlacedField extends SignatureField {
  pageIndex: number
}

function placedFields(pdf: PDFDocument): PlacedField[] {
  const pages = pdf.getPages()
  const widgets = pages.flatMap(({ node }, pageIndex) =>
    itemsAt(node, 'Annots').flatMap((entry) => {
      const widget = pdf.context.lookup(entry)
      return widget instanceof PDFDict ? [{ widget, pageIndex }] : []
    }),
  )
  const pageOfWidget = new Map(widgets.map(({ widget, pageIndex }) => [widget, pageIndex]))
  const pageOf = (field: PDFDict): number => {
    const kids = itemsAt(field, 'Kids').map((kid) => pdf.context.lookup(kid))
    for (const each of [field, ...kids]) {
      const pageIndex = each instanceof PDFDict ? pageOfWidget.get(each) : undefined
      if (pageIndex !== undefined) return pageIndex
    }
    const named = field.get(PDFName.of('P'))
    return pages.findIndex((page) => page.ref === named)
  }

  const fields: PlacedField[] = []
  const seen = new Set<PDFDict>()
  const visit = (node: PDFObject, parentName: string, parentType: PDFObject | undefined) => {
    const widget = pdf.context.lookup(node)
    if (!(widget instanceof PDFDict) || seen.has(widget)) return
    seen.add(widget)
    const name = [parentName, textAt(widget, 'T')].filter(Boolean).join('.')
    const type = at(widget, 'FT') ?? parentType
    const value = at(widget, 'V')
    const isFilled = widget.has(PDFName.of('V')) && value !== PDFNull
    if (isFilled && (type === PDFName.of('Sig') || looksSigned(value)))
      fields.push({
        name,
        value: value instanceof PDFDict ? value : pdf.context.obj({}),
        widget,
        widgetRef: node instanceof PDFRef ? node : undefined,
        pageIndex: pageOf(widget),
      })
    for (const kid of itemsAt(widget, 'Kids')) visit(kid, name, type)
  }
  const form = dictAt(pdf.catalog, 'AcroForm')
  for (const field of form ? itemsAt(form, 'Fields') : []) visit(field, '', undefined)
  for (const { widget } of widgets) {
    visit(topOf(widget), '', undefined)
    visit(widget, '', undefined)
  }
  return fields
}

export const collectSignatureFields = (pdf: PDFDocument): SignatureField[] => placedFields(pdf)

const rangeOf = (value: PDFDict): number[] =>
  itemsAt(value, 'ByteRange').map((each) => (each instanceof PDFNumber ? each.asNumber() : NaN))

function valueThatFillsTheGap(bytes: Buffer, value: PDFDict): Buffer | undefined {
  const contents = at(value, 'Contents')
  const [, length, next] = rangeOf(value)
  const isWholeGap =
    contents instanceof PDFHexString &&
    /^[\da-f\s]*$/i.test(contents.asString()) &&
    bytes.subarray(length, next).equals(Buffer.from(`<${contents.asString()}>`, 'latin1'))
  return isWholeGap ? Buffer.from(contents.asBytes()) : undefined
}

function withContentsInDer(value: PDFDict): PDFDict {
  const contents = at(value, 'Contents')
  if (!(contents instanceof PDFHexString)) return value
  const readable = value.clone()
  const der = inDer(Buffer.from(contents.asBytes()))
  readable.set(PDFName.of('Contents'), PDFHexString.of(der.toString('hex')))
  return readable
}

function withLateBytesAsChange(info: PdfSignatureInfo, bytes: Buffer, value: PDFDict) {
  const [, , next = NaN, length = NaN] = rangeOf(value)
  return !info.coversWholeDocument || next + length === bytes.length
    ? info
    : {
        ...info,
        coversWholeDocument: false,
        problems: [...info.problems, 'document-changed-after-signing' as const],
      }
}

const unproven = (
  info: PdfSignatureInfo,
  status: 'invalid' | 'warning',
  problem: PdfSignatureProblem,
): PdfSignatureInfo => ({ ...info, status, problems: [problem], chain: [], trusted: false })

const damaged = ({ signer: _, ...info }: PdfSignatureInfo): PdfSignatureInfo => ({
  ...unproven(info, 'invalid', 'malformed'),
  coversWholeDocument: false,
})

function judgeSigner(info: PdfSignatureInfo, contents: Buffer, now: Date): PdfSignatureInfo {
  const { signer, certificates } = readSignedData(contents)
  if (!signer || signer.fingerprint256 !== info.signer?.fingerprint)
    return unproven(info, 'invalid', 'signer-certificate-missing')

  const path = pathToTrustedRoot(signer, certificates, TRUSTED_ROOTS, now)
  const problems: PdfSignatureProblem[] = info.problems.filter(
    (problem) => problem !== 'self-signed' && problem !== 'untrusted-issuer',
  )
  if (now > new Date(signer.validTo) && !problems.includes('certificate-expired'))
    problems.push('certificate-expired')
  if (now < new Date(signer.validFrom) && !problems.includes('certificate-not-yet-valid'))
    problems.push('certificate-not-yet-valid')
  const isWeakened = problems.length > 0
  if (!path) problems.push(info.signer.selfSigned ? 'self-signed' : 'untrusted-issuer')
  return {
    ...info,
    status: isWeakened ? 'warning' : path ? 'valid' : 'untrusted',
    problems,
    chain: path?.map(describeCertificate) ?? info.chain,
    trusted: path !== undefined && isWithinItsDates(signer, now),
  }
}

function judge(bytes: Buffer, field: PlacedField, now: Date): PdfSignatureInfo {
  const { value, pageIndex } = field
  let info: PdfSignatureInfo | undefined
  try {
    const readable = { ...field, value: withContentsInDer(value) }
    info = withLateBytesAsChange(verifyOne(bytes, readable, pageIndex), bytes, value)
    const isUnknown = info.kind === 'signature' && !CHECKED_METHODS.has(info.subFilter)
    if (isUnknown && value.keys().length > 0)
      return unproven(info, 'warning', 'unsupported-algorithm')
    const contents = valueThatFillsTheGap(bytes, value)
    if (!contents || info.problems.includes('malformed')) return damaged(info)
    if (info.status === 'invalid') return unproven(info, 'invalid', info.problems[0]!)
    if (info.problems.includes('unsupported-algorithm'))
      return unproven(info, 'warning', 'unsupported-algorithm')
    return judgeSigner(info, inDer(contents), now)
  } catch {
    return damaged(info ?? verifyOne(bytes, { ...field, value: value.context.obj({}) }, pageIndex))
  }
}

const loaded = (bytes: Uint8Array): Promise<PDFDocument> =>
  PDFDocument.load(bytes, {
    ignoreEncryption: true,
    updateMetadata: false,
    throwOnInvalidObject: false,
  })

/** The field as it was signed. A later version of the file may say other things in the name of the signer. */
async function asSigned(bytes: Buffer, field: PlacedField): Promise<PlacedField | undefined> {
  const range = rangeOf(field.value)
  const end = range[2]! + range[3]!
  if (range.length !== 4 || !(end > 0 && end < bytes.length)) return field
  const signed = placedFields(await loaded(bytes.subarray(0, end)))
  const same = signed.find(({ value }) => rangeOf(value).join() === range.join())
  return same && { ...same, pageIndex: field.pageIndex }
}

async function judgeAsSigned(
  bytes: Buffer,
  field: PlacedField,
  now: Date,
): Promise<PdfSignatureInfo> {
  const signed = await asSigned(bytes, field).catch(() => undefined)
  return signed ? judge(bytes, signed, now) : damaged(judge(bytes, field, now))
}

const withoutEncryptedText = (info: PdfSignatureInfo, index: number): PdfSignatureInfo => ({
  ...info,
  fieldName: `Signature ${index + 1}`,
  signerName: undefined,
  reason: undefined,
  location: undefined,
  contactInfo: undefined,
  signingTime: info.signingTimeSigned ? info.signingTime : undefined,
})

const unreadable = (count: number, listed: number): PdfSignatureInfo[] =>
  Array.from({ length: Math.max(count, 0) }, (_, index) => ({
    fieldName: `Signature ${listed + index + 1}`,
    pageIndex: -1,
    kind: 'signature',
    status: 'warning',
    problems: ['unsupported-algorithm'],
    subFilter: '',
    signingTimeSigned: false,
    coversWholeDocument: false,
    chain: [],
    trusted: false,
  }))

function countWritten(bytes: Buffer): number {
  const ranges = new RegExp(`${nameThatBegins(BYTE_RANGE)}\\s*(?:\\[|%|\\d+\\s+\\d+\\s+R)`, 'g')
  return Array.from(bytes.toString('latin1').matchAll(ranges)).length
}

/** Adobe's programs sign the rights that a form gives to its readers (ISO 32000-1, 12.8.2.3). Nobody signs the document with it. */
const usageRightsOf = (pdf: PDFDocument): PDFObject[] => {
  const permissions = dictAt(pdf.catalog, 'Perms')
  return ['UR', 'UR3'].flatMap((key) => (permissions && dictAt(permissions, key)) ?? [])
}

function countFound(pdf: PDFDocument, fields: readonly SignatureField[]): number {
  const values = new Set<PDFObject>([...fields.map(({ value }) => value), ...usageRightsOf(pdf)])
  const withRange = Array.from(values).filter(
    (value) => value instanceof PDFDict && at(value, 'ByteRange') instanceof PDFArray,
  )
  const withoutValue = fields.filter(({ value }) => value.keys().length === 0)
  return withRange.length + withoutValue.length
}

export async function readPdfSignatures(input: Uint8Array): Promise<PdfSignatureInfo[]> {
  const bytes = Buffer.from(input.buffer, input.byteOffset, input.byteLength)
  if (!isMarked(bytes)) return []
  const written = countWritten(bytes)
  try {
    const pdf = await loaded(bytes)
    const now = new Date()
    const fields = placedFields(pdf)
    const judged = await Promise.all(fields.map((field) => judgeAsSigned(bytes, field, now)))
    const signatures = pdf.isEncrypted ? judged.map(withoutEncryptedText) : judged
    return [...signatures, ...unreadable(written - countFound(pdf, fields), signatures.length)]
  } catch {
    return unreadable(written, 0)
  }
}

export async function readPdfSignaturesAt(path: string): Promise<PdfSignatureInfo[]> {
  return (await scanFile(path, LONGEST_MARKER - 1, isMarked))
    ? readPdfSignatures(new Uint8Array(await readFile(path)))
    : []
}
