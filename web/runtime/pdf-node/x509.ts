import { brainpoolP256r1, brainpoolP384r1, brainpoolP512r1 } from '@noble/curves/misc.js'
import { p256, p384, p521 } from '@noble/curves/nist.js'
import { secp256k1 } from '@noble/curves/secp256k1.js'
import { sha1 } from '@noble/hashes/legacy.js'
import { sha224, sha256, sha384, sha512 } from '@noble/hashes/sha2.js'
import { Buffer } from 'buffer'

const HASHES = {
  sha1: { hash: sha1, digestInfo: '3021300906052b0e03021a05000414' },
  sha224: { hash: sha224, digestInfo: '302d300d06096086480165030402040500041c' },
  sha256: { hash: sha256, digestInfo: '3031300d060960864801650304020105000420' },
  sha384: { hash: sha384, digestInfo: '3041300d060960864801650304020205000430' },
  sha512: { hash: sha512, digestInfo: '3051300d060960864801650304020305000440' },
}
type Hash = (typeof HASHES)[keyof typeof HASHES]

export function hashNamed(name: string): Hash {
  const found = HASHES[name.toLowerCase().replace('-', '') as keyof typeof HASHES]
  if (!found) throw new TypeError(`Invalid digest: ${name}`)
  return found
}

const SIGNATURES: Record<string, { keyType: 'rsa' | 'ec'; hash: Hash }> = {
  '1.2.840.113549.1.1.5': { keyType: 'rsa', hash: HASHES.sha1 },
  '1.3.14.3.2.29': { keyType: 'rsa', hash: HASHES.sha1 },
  '1.2.840.113549.1.1.14': { keyType: 'rsa', hash: HASHES.sha224 },
  '1.2.840.113549.1.1.11': { keyType: 'rsa', hash: HASHES.sha256 },
  '1.2.840.113549.1.1.12': { keyType: 'rsa', hash: HASHES.sha384 },
  '1.2.840.113549.1.1.13': { keyType: 'rsa', hash: HASHES.sha512 },
  '1.2.840.10045.4.1': { keyType: 'ec', hash: HASHES.sha1 },
  '1.2.840.10045.4.3.1': { keyType: 'ec', hash: HASHES.sha224 },
  '1.2.840.10045.4.3.2': { keyType: 'ec', hash: HASHES.sha256 },
  '1.2.840.10045.4.3.3': { keyType: 'ec', hash: HASHES.sha384 },
  '1.2.840.10045.4.3.4': { keyType: 'ec', hash: HASHES.sha512 },
}

const RSA_KEY = '1.2.840.113549.1.1.1'
const EC_KEY = '1.2.840.10045.2.1'
const UNCHECKED_KEY_TYPES: Record<string, string> = {
  '1.2.840.113549.1.1.10': 'rsa-pss',
  '1.2.840.10040.4.1': 'dsa',
  '1.3.101.110': 'x25519',
  '1.3.101.111': 'x448',
  '1.3.101.112': 'ed25519',
  '1.3.101.113': 'ed448',
}
const CURVES: Record<string, { name: string; curve: typeof p256 }> = {
  '1.2.840.10045.3.1.7': { name: 'prime256v1', curve: p256 },
  '1.3.132.0.34': { name: 'secp384r1', curve: p384 },
  '1.3.132.0.35': { name: 'secp521r1', curve: p521 },
  '1.3.132.0.10': { name: 'secp256k1', curve: secp256k1 },
  '1.3.36.3.3.2.8.1.1.7': { name: 'brainpoolP256r1', curve: brainpoolP256r1 },
  '1.3.36.3.3.2.8.1.1.11': { name: 'brainpoolP384r1', curve: brainpoolP384r1 },
  '1.3.36.3.3.2.8.1.1.13': { name: 'brainpoolP512r1', curve: brainpoolP512r1 },
}

const ATTRIBUTES: Record<string, string> = {
  '2.5.4.3': 'CN',
  '2.5.4.4': 'SN',
  '2.5.4.5': 'serialNumber',
  '2.5.4.6': 'C',
  '2.5.4.7': 'L',
  '2.5.4.8': 'ST',
  '2.5.4.9': 'street',
  '2.5.4.10': 'O',
  '2.5.4.11': 'OU',
  '2.5.4.12': 'title',
  '2.5.4.13': 'description',
  '2.5.4.15': 'businessCategory',
  '2.5.4.16': 'postalAddress',
  '2.5.4.17': 'postalCode',
  '2.5.4.18': 'postOfficeBox',
  '2.5.4.20': 'telephoneNumber',
  '2.5.4.41': 'name',
  '2.5.4.42': 'GN',
  '2.5.4.43': 'initials',
  '2.5.4.44': 'generationQualifier',
  '2.5.4.45': 'x500UniqueIdentifier',
  '2.5.4.46': 'dnQualifier',
  '2.5.4.65': 'pseudonym',
  '2.5.4.72': 'role',
  '2.5.4.97': 'organizationIdentifier',
  '0.9.2342.19200300.100.1.1': 'UID',
  '0.9.2342.19200300.100.1.3': 'mail',
  '0.9.2342.19200300.100.1.25': 'DC',
  '1.2.840.113549.1.9.1': 'emailAddress',
  '1.2.840.113549.1.9.2': 'unstructuredName',
  '1.2.840.113549.1.9.8': 'unstructuredAddress',
  '1.3.6.1.4.1.311.60.2.1.1': 'jurisdictionL',
  '1.3.6.1.4.1.311.60.2.1.2': 'jurisdictionST',
  '1.3.6.1.4.1.311.60.2.1.3': 'jurisdictionC',
}

const BOOLEAN = 0x01
const INTEGER = 0x02
const BIT_STRING = 0x03
const OCTET_STRING = 0x04
const NULL = 0x05
const OBJECT_IDENTIFIER = 0x06
const UTF8_STRING = 0x0c
const NUMERIC_STRING = 0x12
const PRINTABLE_STRING = 0x13
const TELETEX_STRING = 0x14
const IA5_STRING = 0x16
const UTC_TIME = 0x17
const GENERALIZED_TIME = 0x18
const UNIVERSAL_STRING = 0x1c
const BMP_STRING = 0x1e
const SEQUENCE = 0x30
const SET = 0x31
const VERSION = 0xa0
const ISSUER_UNIQUE_ID = 0x81
const SUBJECT_UNIQUE_ID = 0x82
const EXTENSIONS = 0xa3
const BYTES_PER_CHARACTER: Record<number, number> = {
  [NUMERIC_STRING]: 1,
  [PRINTABLE_STRING]: 1,
  [TELETEX_STRING]: 1,
  [IA5_STRING]: 1,
  [UNIVERSAL_STRING]: 4,
  [BMP_STRING]: 2,
}
const LONGEST_OBJECT_IDENTIFIER = 128
const LONGEST_PRINTED_OBJECT_IDENTIFIER = 79

interface Der {
  tag: number
  raw: Buffer
  body: Buffer
}

function damaged(): never {
  throw new Error('The certificate is damaged')
}

function readDer(bytes: Buffer, at = 0): Der {
  const tag = bytes[at]
  const first = bytes[at + 1]
  if (tag === undefined || first === undefined || (tag & 0x1f) === 0x1f) return damaged()
  let start = at + 2
  let length = first
  if (first >= 0x80) {
    const size = first & 0x7f
    if (size === 0 || size > 4 || start + size > bytes.length) return damaged()
    length = bytes.readUIntBE(start, size)
    if (length < 0x80 || length < 256 ** (size - 1)) return damaged()
    start += size
  }
  const end = start + length
  if (end > bytes.length) return damaged()
  return { tag, raw: bytes.subarray(at, end), body: bytes.subarray(start, end) }
}

function bodyOf(node: Der | undefined, tag: number): Buffer {
  return node?.tag === tag ? node.body : damaged()
}

function partsOf(node: Der | undefined, tag: number, atMost = Infinity): Der[] {
  const body = bodyOf(node, tag)
  const parts: Der[] = []
  for (let at = 0; at < body.length;) {
    const part = readDer(body, at)
    parts.push(part)
    at += part.raw.length
  }
  return parts.length > atMost ? damaged() : parts
}

function bitsOf(node: Der | undefined, tag = BIT_STRING): Buffer {
  const body = bodyOf(node, tag)
  return body[0] === 0 ? body.subarray(1) : damaged()
}

const unsigned = (bytes: Buffer): bigint => BigInt(`0x${bytes.toString('hex') || '0'}`)

function integerOf(node: Der | undefined): bigint {
  const body = bodyOf(node, INTEGER)
  if (body.length === 0) return damaged()
  if (body.length > 1) {
    const signBits = body.readUInt16BE(0) >> 7
    if (signBits === 0 || signBits === 0x1ff) return damaged()
  }
  const value = unsigned(body)
  return body[0]! < 0x80 ? value : value - (1n << BigInt(body.length * 8))
}

function hexOf(value: bigint): string {
  if (value === 0n) return '0'
  const digits = (value < 0n ? -value : value).toString(16).toUpperCase()
  return `${value < 0n ? '-' : ''}${digits.length % 2 ? '0' : ''}${digits}`
}

function oidOf(node: Der | undefined): string {
  const body = bodyOf(node, OBJECT_IDENTIFIER)
  if (body.length > LONGEST_OBJECT_IDENTIFIER) return damaged()
  const arcs: bigint[] = []
  let arc: bigint | undefined
  for (const byte of body) {
    if (arc === undefined && byte === 0x80) return damaged()
    arc = ((arc ?? 0n) << 7n) | BigInt(byte & 0x7f)
    if (byte < 0x80) {
      arcs.push(arc)
      arc = undefined
    }
  }
  const [first, ...rest] = arcs
  if (first === undefined || arc !== undefined) return damaged()
  const root = first < 80n ? first / 40n : 2n
  return [root, first - root * 40n, ...rest].join('.')
}

function algorithmOf(node: Der | undefined) {
  const [type, parameters] = partsOf(node, SEQUENCE, 2)
  const plain = !parameters || parameters.tag === NULL
  const curve = parameters?.tag === OBJECT_IDENTIFIER ? oidOf(parameters) : undefined
  if (plain && parameters?.body.length) damaged()
  if (!plain && !curve) bodyOf(parameters, SEQUENCE)
  return { oid: oidOf(type), plain, curve }
}

function textOf({ tag, body }: Der): string {
  if (tag === UTF8_STRING)
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(body)
  const size = BYTES_PER_CHARACTER[tag]
  if (!size || body.length % size) return damaged()
  const characters: string[] = []
  for (let at = 0; at < body.length; at += size) {
    const code = body.readUIntBE(at, size)
    if (code > 0x10ffff || (code >= 0xd800 && code < 0xe000)) return damaged()
    characters.push(String.fromCodePoint(code))
  }
  return characters.join('')
}

const escaped = (text: string): string =>
  Array.from(text.replace(/[,+"\\<>;]|^#(?!$)|^ | $/g, '\\$&'), (character) =>
    character < ' ' || character === '\x7f'
      ? `\\${Buffer.from(character).toString('hex').toUpperCase()}`
      : character,
  ).join('')

function attributeOf(node: Der): string {
  const [type, value] = partsOf(node, SEQUENCE, 2)
  const oid = oidOf(type)
  const name = ATTRIBUTES[oid] ?? oid.slice(0, LONGEST_PRINTED_OBJECT_IDENTIFIER)
  return `${name}=${escaped(textOf(value ?? damaged()))}`
}

const nameOf = (node: Der | undefined): string =>
  partsOf(node, SEQUENCE)
    .map((relativeName) => partsOf(relativeName, SET).map(attributeOf).join(' + '))
    .filter(Boolean)
    .join('\n')

function timeOf(node: Der | undefined): string {
  const tag = node?.tag === UTC_TIME ? UTC_TIME : GENERALIZED_TIME
  const written = bodyOf(node, tag).toString('latin1')
  const century = written < '50' ? '20' : '19'
  const digits = tag === UTC_TIME ? century + written : written
  const iso = digits.replace(/^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)Z$/, '$1-$2-$3T$4:$5:$6.000Z')
  const date = new Date(iso)
  if (Number.isNaN(date.getTime()) || date.toISOString() !== iso) return damaged()
  const month = date.toUTCString().slice(8, 11)
  const day = String(date.getUTCDate()).padStart(2)
  return `${month} ${day} ${iso.slice(11, 19)} ${date.getUTCFullYear()} GMT`
}

function checkExtensions(node: Der): void {
  const [list] = partsOf(node, EXTENSIONS, 1)
  for (const extension of partsOf(list, SEQUENCE)) {
    const [type, ...rest] = partsOf(extension, SEQUENCE, 3)
    oidOf(type)
    if (rest.length === 2 && bodyOf(rest.shift(), BOOLEAN).length !== 1) damaged()
    bodyOf(rest[0], OCTET_STRING)
  }
}

export interface PublicKey {
  asymmetricKeyType?: string
  asymmetricKeyDetails: { modulusLength?: number; publicExponent?: bigint; namedCurve?: string }
  accepts(hash: Hash, digest: Uint8Array, signature: Uint8Array): boolean
}

function powerModulo(base: bigint, exponent: bigint, modulus: bigint): bigint {
  let result = 1n
  let square = base
  for (let rest = exponent; rest > 0n; rest >>= 1n) {
    if (rest & 1n) result = (result * square) % modulus
    square = (square * square) % modulus
  }
  return result
}

const MOST_RSA_BITS = 16384
const MOST_RSA_EXPONENT_BITS = 64n
const FEWEST_PADDING_BYTES = 8

function rsaKey(modulus: bigint, exponent: bigint, usable: boolean): PublicKey {
  const modulusLength = modulus.toString(2).length
  const size = Math.ceil(modulusLength / 8)
  const canCheck =
    usable &&
    modulusLength <= MOST_RSA_BITS &&
    (modulus & 1n) === 1n &&
    exponent >> MOST_RSA_EXPONENT_BITS === 0n
  return {
    asymmetricKeyType: 'rsa',
    asymmetricKeyDetails: { modulusLength, publicExponent: exponent },
    accepts({ digestInfo }, digest, signature) {
      if (!canCheck || signature.length !== size) return false
      const signed = unsigned(Buffer.from(signature))
      const content = digestInfo + Buffer.from(digest).toString('hex')
      const padding = size - 3 - content.length / 2
      if (signed >= modulus || padding < FEWEST_PADDING_BYTES) return false
      const expected = BigInt(`0x0001${'ff'.repeat(padding)}00${content}`)
      return powerModulo(signed, exponent, modulus) === expected
    },
  }
}

const uncheckedKey = (asymmetricKeyType?: string, namedCurve?: string): PublicKey => ({
  asymmetricKeyType,
  asymmetricKeyDetails: namedCurve ? { namedCurve } : {},
  accepts: () => false,
})

function ecKey(oid: string | undefined, point: Buffer): PublicKey {
  const known = oid === undefined ? undefined : CURVES[oid]
  if (!known) return uncheckedKey('ec', oid)
  const { name, curve } = known
  const { publicKey, publicKeyUncompressed } = curve.lengths
  return {
    asymmetricKeyType: 'ec',
    asymmetricKeyDetails: { namedCurve: name },
    accepts: (_hash, digest, signature) =>
      (point.length === publicKey || point.length === publicKeyUncompressed) &&
      curve.verify(signature, digest, point, { prehash: false, lowS: false, format: 'der' }),
  }
}

function publicKeyOf(node: Der | undefined): PublicKey {
  const [algorithm, bits] = partsOf(node, SEQUENCE, 2)
  const { oid, plain, curve } = algorithmOf(algorithm)
  const key = bitsOf(bits)
  if (oid === EC_KEY) return ecKey(curve, key)
  if (oid !== RSA_KEY) return uncheckedKey(UNCHECKED_KEY_TYPES[oid])
  const [modulus, exponent] = partsOf(readDer(key), SEQUENCE, 2)
  return rsaKey(unsigned(bodyOf(modulus, INTEGER)), unsigned(bodyOf(exponent, INTEGER)), plain)
}

function derIn(source: Uint8Array | string): Buffer {
  if (typeof source !== 'string' && source[0] === SEQUENCE) return Buffer.from(source)
  const text = typeof source === 'string' ? source : Buffer.from(source).toString('latin1')
  const [, base64] =
    /-----BEGIN CERTIFICATE-----([^-]*)-----END CERTIFICATE-----/.exec(text) ?? damaged()
  return Buffer.from(base64!, 'base64')
}

export class X509Certificate {
  readonly raw: Buffer
  readonly serialNumber: string
  readonly issuer: string
  readonly validFrom: string
  readonly validTo: string
  readonly subject: string
  readonly publicKey: PublicKey
  readonly fingerprint256: string
  readonly #signedPart: Buffer
  readonly #algorithm: (typeof SIGNATURES)[string] | undefined
  readonly #signature: Buffer

  constructor(source: Uint8Array | string) {
    const certificate = readDer(derIn(source))
    const [signedPart, algorithm, signature] = partsOf(certificate, SEQUENCE, 3)
    const fields = partsOf(signedPart, SEQUENCE)
    if (fields[0]?.tag === VERSION) integerOf(partsOf(fields.shift(), VERSION, 1)[0])
    const [serial, repeatedAlgorithm, issuer, validity, subject, publicKey, ...optional] = fields
    const [from, to] = partsOf(validity, SEQUENCE, 2)
    for (const tag of [ISSUER_UNIQUE_ID, SUBJECT_UNIQUE_ID])
      if (optional[0]?.tag === tag) bitsOf(optional.shift(), tag)
    if (optional[0]) checkExtensions(optional.shift()!)
    if (optional.length) damaged()

    const { oid, plain } = algorithmOf(algorithm)
    algorithmOf(repeatedAlgorithm)
    const agreed = algorithm!.raw.equals(repeatedAlgorithm!.raw)
    this.#algorithm = plain && agreed ? SIGNATURES[oid] : undefined
    this.#signedPart = signedPart!.raw
    this.#signature = bitsOf(signature)

    this.raw = certificate.raw
    this.serialNumber = hexOf(integerOf(serial))
    this.issuer = nameOf(issuer)
    this.validFrom = timeOf(from)
    this.validTo = timeOf(to)
    this.subject = nameOf(subject)
    this.publicKey = publicKeyOf(publicKey)
    this.fingerprint256 = Buffer.from(sha256(this.raw))
      .toString('hex')
      .toUpperCase()
      .replace(/..(?=.)/g, '$&:')
  }

  verify(key: PublicKey): boolean {
    if (!this.#algorithm || this.#algorithm.keyType !== key.asymmetricKeyType) return false
    const { hash } = this.#algorithm
    return key.accepts(hash, hash.hash(this.#signedPart), this.#signature)
  }
}

export function verify(
  hashName: string,
  data: Uint8Array,
  key: PublicKey,
  signature: Uint8Array,
): boolean {
  const hash = hashNamed(hashName)
  return key.accepts(hash, hash.hash(data), signature)
}
