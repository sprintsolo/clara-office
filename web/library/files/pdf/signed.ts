import {
  PDFArray,
  PDFBool,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFNumber,
  PDFString,
} from 'pdf-lib'
import { collectSignatureFields, mayCarrySignature } from '../../../pdf/signatures'
import type { PdfSignature, Signed } from '../contract'
import type { Effect, Expected } from './effect'
import { ADDED_TO } from './signatures'

/** What a signer permits (ISO 32000-2, table 257). */
const PERMITTED_FROM: Readonly<Record<Effect['kind'], 2 | 3 | 'without limit' | 'never'>> = {
  value: 2,
  annotation: 3,
  comment: 3,
  deletion: 3,
  move: 3,
  link: 3,
  text: 'without limit',
  properties: 'without limit',
  picture: 'without limit',
  stamps: 'without limit',
  newField: 'without limit',
  widget: 'without limit',
  bookmarks: 'without limit',
  attachment: 'without limit',
  rotation: 'without limit',
  crop: 'without limit',
  size: 'without limit',
  order: 'never',
  insertion: 'never',
  removal: 'never',
  sheets: 'never',
  parts: 'never',
  smaller: 'never',
  protection: 'never',
  redaction: 'never',
}

const key = (name: string) => PDFName.of(name)
const dictIn = (dict: PDFDict | undefined, name: string): PDFDict | undefined => {
  const value = dict?.lookup(key(name))
  return value instanceof PDFDict ? value : undefined
}
const listIn = (dict: PDFDict, name: string) => {
  const list = dict.lookup(key(name))
  return list instanceof PDFArray ? list.asArray().map((_, index) => list.lookup(index)) : []
}

type FieldLock = { action: string; fields: readonly string[] }
const fieldLockIn = (dict: PDFDict | undefined): FieldLock[] => {
  const action = dict?.lookup(key('Action'))
  if (!dict || !(action instanceof PDFName)) return []
  const names = listIn(dict, 'Fields').flatMap((name) =>
    name instanceof PDFString || name instanceof PDFHexString ? name.decodeText() : [],
  )
  return [{ action: action.decodeText(), fields: names }]
}
const locks = ({ action, fields }: FieldLock, name: string): boolean => {
  const isNamed = fields.some((field) => name === field || name.startsWith(`${field}.`))
  if (action === 'Include') return isNamed
  return action === 'Exclude' ? !isNamed : true
}

type Limits = {
  level?: number
  fieldLocks: readonly FieldLock[]
  drawsAllFields: boolean
  hasRightsOfReaders: boolean
  hasUnknownSigner: boolean
}

const loaded = (file: Uint8Array) =>
  PDFDocument.load(file, { updateMetadata: false, throwOnInvalidObject: false })

const endOfSigned = (signature: PDFDict): number => {
  const [, , start, length] = listIn(signature, 'ByteRange')
  return start instanceof PDFNumber && length instanceof PDFNumber
    ? start.asNumber() + length.asNumber()
    : NaN
}

/** The field says what its signer locks (ISO 32000-2, table 236), and the signature says it again. */
async function limitsIn(file: Uint8Array, signatures: readonly PdfSignature[]): Promise<Limits> {
  const document = await loaded(file)
  const fields = collectSignatureFields(document)
  const ends = fields
    .filter((_, index) => signatures[index]?.state !== 'broken')
    .map(({ value }) => endOfSigned(value))
    .filter((end) => end < file.length)
  const versionsAsSigned = await Promise.all(ends.map((end) => loaded(file.subarray(0, end))))
  const fieldsNowAndWhenSigned = [...fields, ...versionsAsSigned.flatMap(collectSignatureFields)]
  const signed = fieldsNowAndWhenSigned.map(({ value, widget }) => {
    const lock = dictIn(widget, 'Lock') ?? dictIn(dictIn(widget, 'Parent'), 'Lock')
    const said = listIn(value, 'Reference').flatMap((each) =>
      each instanceof PDFDict && each.lookup(key('TransformMethod')) === key('FieldMDP')
        ? fieldLockIn(dictIn(each, 'TransformParams'))
        : [],
    )
    const level = lock?.lookup(key('P'))
    return {
      level: level instanceof PDFNumber ? level.asNumber() : [],
      locks: [...fieldLockIn(lock), ...said],
    }
  })
  const levels = [
    ...signatures.flatMap(({ certifies = [] }) => certifies),
    ...signed.flatMap(({ level }) => level),
  ]
  const permissions = dictIn(document.catalog, 'Perms')
  return {
    ...(levels.length && { level: Math.min(...levels) }),
    fieldLocks: signed.flatMap(({ locks }) => locks),
    drawsAllFields:
      dictIn(document.catalog, 'AcroForm')?.lookup(key('NeedAppearances')) === PDFBool.True,
    hasUnknownSigner: signatures.length > fields.length,
    hasRightsOfReaders: ['UR', 'UR3'].some((right) => !!dictIn(permissions, right)),
  }
}

const fieldOf = (effect: Effect): string | undefined => {
  if (effect.kind === 'newField') return effect.field.place.field
  return effect.kind === 'value' || effect.kind === 'widget' ? effect.field : undefined
}

function forbidden(
  { level, fieldLocks, drawsAllFields }: Limits,
  { effect }: Expected,
): string | undefined {
  const from = PERMITTED_FROM[effect.kind]
  if (from === 'never')
    return 'This edit writes the whole file anew, and a signature holds only for the bytes that were signed.'
  if (level !== undefined && (from === 'without limit' || level < from))
    return 'Whoever signed the file forbids this change.'
  const field = fieldOf(effect)
  if (field !== undefined && fieldLocks.some((lock) => locks(lock, field)))
    return `Whoever signed the file locked the field ${JSON.stringify(field)}.`
  if (field !== undefined && fieldLocks.length && drawsAllFields)
    return 'The file asks that all its fields are drawn again after a change, and whoever signed it locked some of them.'
}

export type SignedFile = {
  whyNeverAllowed(expected: readonly Expected[]): string | undefined
  isKeptIn(file: Uint8Array, signaturesNow: readonly PdfSignature[]): boolean
}

export const refusedAsSigned = (signatures: readonly PdfSignature[], reason?: string): Signed => ({
  status: 'signed',
  reason:
    reason === undefined
      ? 'The file is signed, and the request does not allow a change after signing.'
      : `The file is signed. ${reason}`,
  signatures,
  canBeAllowed: reason === undefined,
})

const isSameSignature = (was: PdfSignature, is: PdfSignature | undefined): boolean => {
  if (!is) return false
  const isAsGood = is.state === was.state || (was.state === 'intact' && is.state === 'addedTo')
  const [restWas, restIs] = [was, is].map(({ state: _, problems, ...rest }) =>
    JSON.stringify([rest, problems.filter((problem) => problem !== ADDED_TO)]),
  )
  return isAsGood && restWas === restIs
}

/** A signature holds for the bytes that it was made for, at the places where they were. */
const beginsWith = (file: Uint8Array, start: Uint8Array) =>
  Buffer.compare(file.subarray(0, start.length), start) === 0

export async function signedFile(
  source: Uint8Array,
  signatures: readonly PdfSignature[],
): Promise<SignedFile | undefined> {
  if (!signatures.length && !mayCarrySignature(source)) return
  const limits = await limitsIn(source, signatures)
  if (!signatures.length && !limits.hasRightsOfReaders) return
  return {
    whyNeverAllowed(expected) {
      if (limits.hasRightsOfReaders)
        return 'A program of Adobe signed what readers may do with the file, and an edit takes that away.'
      if (limits.hasUnknownSigner)
        return 'The form of the file does not name one of its signatures, so that nobody can tell what the signer permits.'
      for (const each of expected) {
        const reason = forbidden(limits, each)
        if (reason) return `Edit ${each.edit}: ${reason}`
      }
    },
    isKeptIn: (file, signaturesNow) =>
      beginsWith(file, source) &&
      signaturesNow.length === signatures.length &&
      signatures.every((signature, index) => isSameSignature(signature, signaturesNow[index])),
  }
}
