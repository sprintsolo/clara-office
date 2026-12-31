import { createHash, X509Certificate } from 'node:crypto'
import forge from 'node-forge'
import { factsOf } from './certificate-chain'

type Asn1 = forge.asn1.Asn1
type Shape = readonly [tagClass: forge.asn1.Class, type: number, isConstructed: boolean]

const { asn1 } = forge
const { UNIVERSAL, CONTEXT_SPECIFIC } = asn1.Class
const SEQUENCE: Shape = [UNIVERSAL, asn1.Type.SEQUENCE, true]
const SET: Shape = [UNIVERSAL, asn1.Type.SET, true]
const OID: Shape = [UNIVERSAL, asn1.Type.OID, false]
const INTEGER: Shape = [UNIVERSAL, asn1.Type.INTEGER, false]
const NULL: Shape = [UNIVERSAL, asn1.Type.NULL, false]
const OCTETS: Shape = [UNIVERSAL, asn1.Type.OCTETSTRING, false]
const TAG_0: Shape = [CONTEXT_SPECIFIC, 0, true]
const TAG_1: Shape = [CONTEXT_SPECIFIC, 1, true]

const SIGNED_DATA = '1.2.840.113549.1.7.2'
const CONTENT_TYPE = '1.2.840.113549.1.9.3'
const MESSAGE_DIGEST = '1.2.840.113549.1.9.4'
const SIGNING_CERTIFICATE = '1.2.840.113549.1.9.16.2.12'
const SIGNING_CERTIFICATE_V2 = '1.2.840.113549.1.9.16.2.47'
const HASHES: Record<string, string> = {
  '2.16.840.1.101.3.4.2.1': 'sha256',
  '2.16.840.1.101.3.4.2.2': 'sha384',
  '2.16.840.1.101.3.4.2.3': 'sha512',
}

class Parts {
  private readonly nodes: Asn1[]
  constructor(node: Asn1) {
    if (!Array.isArray(node.value)) throw new Error('a part without parts')
    this.nodes = [...node.value]
  }
  maybe([tagClass, type, isConstructed]: Shape): Asn1 | undefined {
    const [next] = this.nodes
    const isMeant =
      next?.tagClass === tagClass &&
      Number(next.type) === type &&
      next.constructed === isConstructed
    return isMeant ? this.nodes.shift() : undefined
  }
  take(shape: Shape): Asn1 {
    const node = this.maybe(shape)
    if (!node) throw new Error('a part is missing or of another kind')
    return node
  }
  in(shape: Shape): Parts {
    return new Parts(this.take(shape))
  }
  text(shape: Shape): string {
    return this.take(shape).value as string
  }
  oid(): string {
    return asn1.derToOid(this.text(OID))
  }
  all(shape: Shape): Asn1[] {
    const taken: Asn1[] = []
    while (this.nodes.length > 0) taken.push(this.take(shape))
    return taken
  }
  algorithm(): string {
    const parts = this.in(SEQUENCE)
    const oid = parts.oid()
    parts.maybe(NULL)
    parts.end()
    return oid
  }
  end(): void {
    if (this.nodes.length > 0) throw new Error('a part too many')
  }
}

const derOf = (node: Asn1): string => asn1.toDer(node).getBytes()

function elementLength(bytes: Buffer): number {
  const length = bytes.readUInt8(1)
  return length < 0x80 ? 2 + length : length - 0x7e + bytes.readUIntBE(2, length - 0x80)
}

function takeVersion(parts: Parts, known: readonly number[]): void {
  const version = parts.text(INTEGER)
  if (version.length !== 1 || !known.includes(version.charCodeAt(0)))
    throw new Error('an unknown version')
}

function attributesOf(node: Asn1): Map<string, Asn1> {
  const attributes = new Map<string, Asn1>()
  for (const each of new Parts(node).all(SEQUENCE)) {
    const attribute = new Parts(each)
    const oid = attribute.oid()
    if (attributes.has(oid)) throw new Error('an attribute is there twice')
    attributes.set(oid, attribute.take(SET))
    attribute.end()
  }
  return attributes
}

function isNamedBy(attributes: Map<string, Asn1>, certificate: X509Certificate): boolean {
  const newer = attributes.get(SIGNING_CERTIFICATE_V2)
  const named = newer ?? attributes.get(SIGNING_CERTIFICATE)
  if (!named) return true
  const identifier = new Parts(named).in(SEQUENCE).in(SEQUENCE).in(SEQUENCE)
  const algorithm = newer && identifier.maybe(SEQUENCE)
  const hash = !newer ? 'sha1' : algorithm ? HASHES[new Parts(algorithm).oid()] : 'sha256'
  return (
    hash !== undefined &&
    createHash(hash).update(certificate.raw).digest().toString('latin1') === identifier.text(OCTETS)
  )
}

function certificatesIn(node: Asn1 | undefined): X509Certificate[] {
  const entries = Array.isArray(node?.value) ? node.value : []
  return entries.flatMap((entry) => {
    try {
      return [new X509Certificate(Buffer.from(derOf(entry), 'latin1'))]
    } catch {
      return []
    }
  })
}

export interface SignedData {
  /** Missing when no certificate is the one that the signature names. */
  signer: X509Certificate | undefined
  certificates: X509Certificate[]
}

/** The frame around a signature (RFC 5652). Nothing signs it, so it has to be exactly what the standard says. */
export function readSignedData(contents: Buffer): SignedData {
  const length = elementLength(contents)
  if (contents.subarray(length).some((byte) => byte !== 0)) throw new Error('more than one value')
  const der = contents.subarray(0, length).toString('latin1')
  const outer = new Parts(asn1.create(UNIVERSAL, asn1.Type.SEQUENCE, true, [asn1.fromDer(der)]))
  const content = outer.in(SEQUENCE)
  if (content.oid() !== SIGNED_DATA) throw new Error('not signed data')
  const wrapper = content.in(TAG_0)
  content.end()
  const signed = wrapper.in(SEQUENCE)
  wrapper.end()

  takeVersion(signed, [1, 3, 4, 5])
  const digests = signed
    .in(SET)
    .all(SEQUENCE)
    .map((each) => new Parts(each).oid())
  const encapsulated = signed.in(SEQUENCE)
  const contentType = encapsulated.oid()
  encapsulated.end()
  const certificates = certificatesIn(signed.maybe(TAG_0))
  signed.maybe(TAG_1)
  const signers = signed.in(SET)
  signed.end()

  const info = signers.in(SEQUENCE)
  signers.end()
  takeVersion(info, [1])
  const name = info.in(SEQUENCE)
  const issuer = derOf(name.take(SEQUENCE))
  const serialNumber = name.text(INTEGER)
  name.end()
  if (!digests.includes(info.algorithm())) throw new Error('a digest that is not announced')
  const signedAttributes = info.maybe(TAG_0)
  info.algorithm()
  info.take(OCTETS)
  info.maybe(TAG_1)
  info.end()

  const attributes = signedAttributes ? attributesOf(signedAttributes) : new Map<string, Asn1>()
  if (signedAttributes) {
    const type = new Parts(attributes.get(CONTENT_TYPE)!)
    if (type.oid() !== contentType) throw new Error('another type of content was signed')
    new Parts(attributes.get(MESSAGE_DIGEST)!).take(OCTETS)
  }
  const signer = certificates.find((certificate) => {
    const facts = factsOf(certificate)
    return facts.issuer === issuer && facts.serialNumber === serialNumber
  })
  return {
    signer: signer && isNamedBy(attributes, signer) ? signer : undefined,
    certificates,
  }
}
