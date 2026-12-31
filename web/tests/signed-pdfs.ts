import { generateKeyPairSync, randomBytes, X509Certificate } from 'node:crypto'
import forge from 'node-forge'
import { PDFDocument } from 'pdf-lib'
import { loadCertificate, signPdf, type SignPdfOptions } from '../../apps/pdf/src/main/pdf-sign'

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

/** Every certificate is made while the tests run, so no private key is ever in a file of the repository. */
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

export async function contract(change?: (pdf: PDFDocument) => void): Promise<Uint8Array> {
  const pdf = await PDFDocument.create()
  pdf.addPage([400, 300]).drawText('The price is 1000 won.', { x: 40, y: 200, size: 18 })
  change?.(pdf)
  return pdf.save({ useObjectStreams: false })
}

export const signedBy = async (
  signer: Identity,
  pdf: Uint8Array | Promise<Uint8Array> = contract(),
  options: SignPdfOptions = {},
): Promise<Buffer> =>
  Buffer.from(
    await signPdf(new Uint8Array(await pdf), {
      loaded: loadCertificate(certificateFile(signer), PASSWORD),
      ...options,
    }),
  )

/** As a program would change it that knows nothing of signatures: nothing moves. */
export function overwritten(pdf: Buffer, old: string, next: string, from = 0): Buffer {
  const at = pdf.indexOf(old, from, 'latin1')
  if (at < 0 || old.length !== next.length) throw new Error(`cannot write ${next} over ${old}`)
  const changed = Buffer.from(pdf)
  changed.write(next, at, 'latin1')
  return changed
}
