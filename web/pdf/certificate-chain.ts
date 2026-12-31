import type { X509Certificate } from 'node:crypto'
import forge from 'node-forge'

type Asn1 = forge.asn1.Asn1

const { asn1 } = forge
const LONGEST_SEARCH = 64
const DIGITAL_SIGNATURE = 0
const NON_REPUDIATION = 1
const KEY_CERT_SIGN = 5
const ANY_USE = '2.5.29.37.0'
const EMAIL_PROTECTION = '1.3.6.1.5.5.7.3.4'
const DOCUMENT_SIGNING = ['1.3.6.1.5.5.7.3.36', '1.2.840.113583.1.1.5', '1.3.6.1.4.1.311.10.3.12']
const FOR_PEOPLE = new Set([ANY_USE, EMAIL_PROTECTION, ...DOCUMENT_SIGNING])
const UNDERSTOOD = new Set(['2.5.29.15', '2.5.29.19', '2.5.29.32', '2.5.29.37'])
const NAME_CONSTRAINTS = '2.5.29.30'

const childrenOf = (node: Asn1 | undefined): Asn1[] =>
  Array.isArray(node?.value) ? node.value : []
const bytesOf = (node: Asn1 | undefined): string => {
  if (typeof node?.value !== 'string') throw new Error('not a primitive value')
  return node.value
}
const isTagged = (node: Asn1 | undefined, tag: number): boolean =>
  node?.tagClass === asn1.Class.CONTEXT_SPECIFIC && Number(node.type) === tag

interface Extension {
  critical: boolean
  value: string
}

export interface CertificateFacts {
  serialNumber: string
  issuer: string
  subject: string
  extensions: ReadonlyMap<string, Extension>
}

export function factsOf(certificate: X509Certificate): CertificateFacts {
  const [body] = childrenOf(asn1.fromDer(certificate.raw.toString('latin1')))
  const fields = childrenOf(body)
  const [serialNumber, , issuer, , subject] = isTagged(fields[0], 0) ? fields.slice(1) : fields
  if (!issuer || !subject) throw new Error('not a certificate')
  const list = childrenOf(fields.find((field) => isTagged(field, 3)))[0]
  const extensions = new Map<string, Extension>()
  for (const [id, ...rest] of childrenOf(list).map(childrenOf)) {
    const oid = asn1.derToOid(bytesOf(id))
    if (extensions.has(oid)) throw new Error('an extension is there twice')
    extensions.set(oid, { critical: rest.length > 1, value: bytesOf(rest.at(-1)) })
  }
  return {
    serialNumber: bytesOf(serialNumber),
    issuer: asn1.toDer(issuer).getBytes(),
    subject: asn1.toDer(subject).getBytes(),
    extensions,
  }
}

const hasOnlyUnderstoodLimits = ({ extensions }: CertificateFacts): boolean =>
  !extensions.has(NAME_CONSTRAINTS) &&
  Array.from(extensions).every(([oid, { critical }]) => !critical || UNDERSTOOD.has(oid))

function mayBeUsedTo(facts: CertificateFacts, ...uses: number[]): boolean {
  const extension = facts.extensions.get('2.5.29.15')
  if (!extension) return true
  const value = asn1.fromDer(extension.value)
  if (Number(value.type) !== asn1.Type.BITSTRING) return false
  const [unused = 0, first = 0] = Buffer.from(bytesOf(value), 'latin1')
  const bits = first & (0xff << unused)
  return uses.some((use) => (bits & (0x80 >> use)) !== 0)
}

function isForPeople({ extensions }: CertificateFacts): boolean {
  const extension = extensions.get('2.5.29.37')
  return (
    !extension ||
    childrenOf(asn1.fromDer(extension.value)).some((use) =>
      FOR_PEOPLE.has(asn1.derToOid(bytesOf(use))),
    )
  )
}

function mayIssueAbove(facts: CertificateFacts, authoritiesBelow: number): boolean {
  const extension = facts.extensions.get('2.5.29.19')
  if (!extension) return false
  const [isAuthority, longestPath] = childrenOf(asn1.fromDer(extension.value))
  if (Number(isAuthority?.type) !== asn1.Type.BOOLEAN || bytesOf(isAuthority) !== '\xff')
    return false
  return (
    !longestPath ||
    authoritiesBelow <= asn1.derToInteger(forge.util.createBuffer(bytesOf(longestPath)))
  )
}

export const isWithinItsDates = (certificate: X509Certificate, at: Date): boolean =>
  new Date(certificate.validFrom) <= at && at <= new Date(certificate.validTo)

const isIssuedBy = (certificate: X509Certificate, issuer: X509Certificate): boolean => {
  try {
    return certificate.verify(issuer.publicKey)
  } catch {
    return false
  }
}

export function pathToTrustedRoot(
  signer: X509Certificate,
  others: readonly X509Certificate[],
  roots: ReadonlyMap<string, string>,
  now: Date,
): X509Certificate[] | undefined {
  const readable = others.slice(0, LONGEST_SEARCH).flatMap((certificate) => {
    try {
      return [{ certificate, facts: factsOf(certificate) }]
    } catch {
      return []
    }
  })
  const fewestBelow = new Map<X509Certificate, number>()

  const climb = (
    certificate: X509Certificate,
    facts: CertificateFacts,
    authoritiesBelow: number,
  ): X509Certificate[] | undefined => {
    if (roots.has(certificate.fingerprint256)) return [certificate]
    if (!hasOnlyUnderstoodLimits(facts) || !isForPeople(facts)) return undefined
    for (const issuer of readable) {
      if (issuer.facts.subject !== facts.issuer) continue
      if (authoritiesBelow >= (fewestBelow.get(issuer.certificate) ?? Infinity)) continue
      if (
        !mayIssueAbove(issuer.facts, authoritiesBelow) ||
        !mayBeUsedTo(issuer.facts, KEY_CERT_SIGN) ||
        !isWithinItsDates(issuer.certificate, now) ||
        !isIssuedBy(certificate, issuer.certificate)
      )
        continue
      fewestBelow.set(issuer.certificate, authoritiesBelow)
      const isReissued = issuer.facts.subject === issuer.facts.issuer
      const rest = climb(issuer.certificate, issuer.facts, authoritiesBelow + (isReissued ? 0 : 1))
      if (rest) return [certificate, ...rest]
    }
    return undefined
  }

  try {
    const facts = factsOf(signer)
    return mayBeUsedTo(facts, DIGITAL_SIGNATURE, NON_REPUDIATION)
      ? climb(signer, facts, 0)
      : undefined
  } catch {
    return undefined
  }
}
