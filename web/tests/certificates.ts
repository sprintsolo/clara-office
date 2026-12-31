import { generateKeyPairSync, randomBytes, X509Certificate } from 'node:crypto'
import forge from 'node-forge'

const DAY = 24 * 60 * 60 * 1000
export const daysFromNow = (days: number): Date => new Date(Date.now() + days * DAY)

export const PASSWORD = randomBytes(12).toString('hex')

export interface Identity {
  certificate: forge.pki.Certificate
  key: forge.pki.rsa.PrivateKey
  issuer: Identity | null
}

type Extension = Record<string, unknown>
export const AUTHORITY: Extension[] = [
  { name: 'basicConstraints', cA: true, critical: true },
  { name: 'keyUsage', keyCertSign: true, cRLSign: true, critical: true },
]
export const PERSON: Extension[] = [
  { name: 'basicConstraints', cA: false },
  { name: 'keyUsage', digitalSignature: true, nonRepudiation: true, critical: true },
]

function newKeys() {
  const { publicKey, privateKey } = generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  })
  return {
    publicKey: forge.pki.publicKeyFromPem(publicKey),
    key: forge.pki.privateKeyFromPem(privateKey),
  }
}

export function issue(
  name: string,
  issuer: Identity | null,
  extensions: Extension[],
  [from, to]: [Date, Date] = [daysFromNow(-30), daysFromNow(365)],
): Identity {
  const { publicKey, key } = newKeys()
  const certificate = forge.pki.createCertificate()
  certificate.publicKey = publicKey
  certificate.serialNumber = `01${randomBytes(8).toString('hex')}`
  certificate.validity.notBefore = from
  certificate.validity.notAfter = to
  const subject = [{ shortName: 'CN', value: name }]
  certificate.setSubject(subject)
  certificate.setIssuer(issuer ? issuer.certificate.subject.attributes : subject)
  certificate.setExtensions(extensions)
  certificate.sign(issuer?.key ?? key, forge.md.sha256.create())
  return { certificate, key, issuer }
}

export function reissued(identity: Identity, issuer: Identity): Identity {
  const copy = forge.pki.certificateFromPem(forge.pki.certificateToPem(identity.certificate))
  copy.setIssuer(issuer.certificate.subject.attributes)
  copy.sign(issuer.key, forge.md.sha256.create())
  return { ...identity, certificate: copy, issuer }
}

const lineOf = (identity: Identity): Identity[] =>
  identity.issuer ? [identity, ...lineOf(identity.issuer)] : [identity]

export const certificateFile = (identity: Identity, password = PASSWORD): Buffer =>
  Buffer.from(
    forge.asn1
      .toDer(
        forge.pkcs12.toPkcs12Asn1(
          identity.key,
          lineOf(identity).map(({ certificate }) => certificate),
          password,
          { algorithm: '3des' },
        ),
      )
      .getBytes(),
    'binary',
  )

export const fingerprintOf = ({ certificate }: Identity): string =>
  new X509Certificate(forge.pki.certificateToPem(certificate)).fingerprint256
