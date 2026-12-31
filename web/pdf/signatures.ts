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
import { readSignedData } from './signed-data'
import { TRUSTED_ROOTS } from './trusted-roots'

export { describeCertificate, mayCarrySignature } from '../../apps/pdf/src/main/pdf-signatures'

type SignatureField = ReturnType<typeof collectReadableFields>[number]

const MARKERS = ['/ByteRange', '/Adobe.PPK', '/adbe.', '/ETSI.', '/DocTimeStamp'].map((marker) =>
  Buffer.from(marker),
)
const LONGEST_MARKER = Math.max(...MARKERS.map((marker) => marker.length))
const isMarked = (bytes: Buffer): boolean => MARKERS.some((marker) => bytes.includes(marker))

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
  for (const { widget } of widgets) visit(topOf(widget), '', undefined)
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
  try {
    const info = withLateBytesAsChange(verifyOne(bytes, field, pageIndex), bytes, value)
    const contents = valueThatFillsTheGap(bytes, value)
    if (!contents || info.problems.includes('malformed')) return damaged(info)
    if (info.kind === 'signature' && !CHECKED_METHODS.has(info.subFilter))
      return unproven(info, 'warning', 'unsupported-algorithm')
    if (info.status === 'invalid') return unproven(info, 'invalid', info.problems[0]!)
    if (info.problems.includes('unsupported-algorithm'))
      return unproven(info, 'warning', 'unsupported-algorithm')
    return judgeSigner(info, contents, now)
  } catch {
    return damaged(verifyOne(bytes, { ...field, value: value.context.obj({}) }, pageIndex))
  }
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
  const key = '/ByteRange'
  let count = 0
  for (let from = bytes.indexOf(key); from >= 0; from = bytes.indexOf(key, from + key.length)) {
    const after = bytes.toString('latin1', from + key.length, from + key.length + 16)
    if (/^\s*\[/.test(after)) count++
  }
  return count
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
    const pdf = await PDFDocument.load(bytes, {
      ignoreEncryption: true,
      updateMetadata: false,
      throwOnInvalidObject: false,
    })
    const now = new Date()
    const fields = placedFields(pdf)
    const judged = fields.map((field) => judge(bytes, field, now))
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
