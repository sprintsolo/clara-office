import { X509Certificate } from 'node:crypto'
import forge from 'node-forge'
import { PDFName, PDFString, type PDFDocument } from 'pdf-lib'
import { beforeAll, describe, expect, test, vi } from 'vitest'
import { pathToTrustedRoot } from '../pdf/certificate-chain'
import { collectSignatureFields, readPdfSignatures } from '../pdf/signatures'
import {
  AUTHORITY,
  daysFromNow,
  fingerprintOf,
  issue,
  PERSON,
  reissued,
  type Identity,
} from './certificates'
import { contract, overwrittenInPlace, signedBy } from './signed-pdfs'

const roots = vi.hoisted(() => new Map<string, string>())
vi.mock('../pdf/trusted-roots', () => ({ TRUSTED_ROOTS: roots }))
vi.mock('../../apps/pdf/src/main/pdf-signatures', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  collectSignatureFields: (pdf: PDFDocument) => collectSignatureFields(pdf),
}))

const VALID = { status: 'valid', problems: [], coversWholeDocument: true, trusted: true }
const DAMAGED = { status: 'invalid', problems: ['malformed'], trusted: false, chain: [] }
const NOT_CHECKED = { status: 'warning', problems: ['unsupported-algorithm'], trusted: false }

let root: Identity
let alice: Identity
let bob: Identity
let signed: Buffer
let signedTwice: Buffer
beforeAll(async () => {
  root = issue('Test Root', null, AUTHORITY)
  roots.set(fingerprintOf(root), 'Test Root')
  alice = issue('Alice Example', root, PERSON)
  bob = issue('Bob Example', root, PERSON)
  signed = await signedBy(alice)
  signedTwice = await signedBy(bob, signed)
})

const judged = async (pdf: Uint8Array) => (await readPdfSignatures(pdf))[0]
const rangeIn = (pdf: Buffer) =>
  /\/ByteRange\s*\[\s*0\s+(\d+)\s+(\d+)\s+(\d+)[^\]]*\]/.exec(pdf.toString('latin1'))!

describe('what was signed', () => {
  test('a signature over the whole document is valid', async () => {
    expect(await judged(signed)).toMatchObject({
      ...VALID,
      signer: { commonName: 'Alice Example' },
      chain: [{ commonName: 'Alice Example' }, { commonName: 'Test Root' }],
    })
  })

  test('a signature that says where it ends and not how long it is counts as well', async () => {
    const start = signed.indexOf('/Contents <') + '/Contents <'.length
    const der = /^3082(.{4})/.exec(signed.toString('latin1', start, start + 8))!
    const end = start + 8 + 2 * parseInt(der[1]!, 16)
    const pdf = Buffer.concat([
      signed.subarray(0, start),
      Buffer.from('3080'),
      signed.subarray(start + 8, end),
      Buffer.from('0000'),
      signed.subarray(end),
    ])
    expect(await judged(pdf)).toMatchObject({ ...VALID, signer: { commonName: 'Alice Example' } })
    const more = Buffer.from(pdf)
    more.write('0101', end, 'latin1')
    expect(await judged(more)).toMatchObject(DAMAGED)
  })

  test('a second signature leaves the first one unbroken', async () => {
    expect(await readPdfSignatures(signedTwice)).toMatchObject([
      {
        status: 'warning',
        problems: ['document-changed-after-signing'],
        coversWholeDocument: false,
        trusted: true,
      },
      VALID,
    ])
  })

  test.each(['\n', ' ', '%%EOF\n'])(
    '%j behind the signed bytes is a later change',
    async (late) => {
      expect(await judged(Buffer.concat([signed, Buffer.from(late)]))).toMatchObject({
        status: 'warning',
        problems: ['document-changed-after-signing'],
        coversWholeDocument: false,
      })
    },
  )

  test('what the signer said is read from the signed bytes', async () => {
    const pdf = await signedBy(alice, contract(), { reason: 'Seen', certifyLevel: 2 })
    const text = pdf.toString('latin1')
    const own = /(\d+) 0 obj\s*<<(?:(?!endobj)[^])*\/ByteRange(?:(?!endobj)[^])*endobj/.exec(text)!
    const next = own[0].replace(/\/Reason\s*(?:\([^)]*\)|<[^>]*>)/, '/Reason (Paid)')
    const later = Buffer.concat([pdf, Buffer.from(`${next.replace('/P 2', '/P 1')}\n`, 'latin1')])
    expect(next).not.toBe(own[0])
    expect(await judged(later)).toMatchObject({
      problems: ['document-changed-after-signing'],
      reason: 'Seen',
      certifiedLevel: 2,
    })
  })

  test('a changed byte inside is no valid signature', async () => {
    expect(
      await judged(overwrittenInPlace(signed, '/MediaBox [ 0 0 400', '/MediaBox [ 0 0 401')),
    ).toMatchObject({
      status: 'invalid',
      problems: ['digest-mismatch'],
      trusted: false,
    })
  })

  test('nothing but its own value may be left out', async () => {
    const [, end] = rangeIn(signed)
    const value = signed.subarray(Number(end), Number(rangeIn(signed)[2]))
    const middle = Number(end) + value.length - 200
    const changed = overwrittenInPlace(signed, '0'.repeat(20), '> /Reason (More) <00', middle)
    expect(await judged(changed)).toMatchObject({ ...DAMAGED, coversWholeDocument: false })
  })
})

describe('what cannot be read or checked is listed', () => {
  const inSecond = (old: string, next: string) =>
    overwrittenInPlace(signedTwice, old, next, signedTwice.lastIndexOf('/ByteRange'))

  test('a damaged range', async () => {
    expect(await judged(overwrittenInPlace(signed, '/ByteRange', '/ByteRangX'))).toMatchObject(
      DAMAGED,
    )
  })

  test('a damaged value, next to a good one', async () => {
    expect(await readPdfSignatures(inSecond('/Contents <30', '/Contents <31'))).toMatchObject([
      { problems: ['document-changed-after-signing'], trusted: true },
      DAMAGED,
    ])
  })

  const ALGORITHM = '06092a864886f70d0101'
  test.each([
    ['another digest', '01', '0d'],
    ['another kind of key', '01', '07'],
  ])('a signature that says %s was used', async (_name, own, other) => {
    const at = signed
      .toString('latin1')
      .toLowerCase()
      .lastIndexOf(ALGORITHM + own)
    const changed = Buffer.from(signed)
    changed.write(other, at + ALGORITHM.length, 'latin1')
    expect((await judged(changed))!.status).not.toBe('valid')
  })

  test('damaged certificates, next to a good signature', async () => {
    const from = signedTwice.lastIndexOf('/Contents <')
    const certificate = signedTwice.toString('latin1').toLowerCase().indexOf('a0030201', from)
    for (let at = certificate; at < certificate + 1200; at += 34) {
      const damaged = Buffer.from(signedTwice)
      const isAllOnes = damaged.toString('latin1', at, at + 2).toLowerCase() === 'ff'
      damaged.write(isAllOnes ? '00' : 'ff', at, 'latin1')
      const [first, second, ...more] = await readPdfSignatures(damaged)
      expect(first).toMatchObject({ problems: ['document-changed-after-signing'], trusted: true })
      expect(second).toMatchObject({ trusted: false })
      expect(second!.status).not.toBe('valid')
      expect(more).toEqual([])
    }
  })

  test('an object that is gone', async () => {
    const start = signedTwice.lastIndexOf(' obj\n', signedTwice.lastIndexOf('/ByteRange'))
    const damaged = Buffer.from(signedTwice)
    damaged.write(' xxx\n', start, 'latin1')
    const listed = await readPdfSignatures(damaged)
    expect(listed).toHaveLength(2)
    expect(listed.map(({ status }) => status)).not.toContain('valid')
  })

  test('one that its field no longer names', async () => {
    const left = overwrittenInPlace(signed, '/V ', '/X ')
    expect(await readPdfSignatures(left)).toMatchObject([NOT_CHECKED])
  })

  test('one whose field is written again behind the end of the file', async () => {
    const field = /(\d+) 0 obj\s*<<(?:(?!endobj)[^])*\/FT \/Sig/.exec(signed.toString('latin1'))![1]
    const late = Buffer.from(`${field} 0 obj\n<< /FT /Tx /T (Signature1) >>\nendobj\n`)
    expect(await readPdfSignatures(Buffer.concat([signed, late]))).toMatchObject([NOT_CHECKED])
  })

  test.each(['adbe.pkcs7.detachex', 'adbe.x509.rsa.sha1x'])(
    'the unknown method %s',
    async (name) => {
      expect(await judged(overwrittenInPlace(signed, 'adbe.pkcs7.detached', name))).toMatchObject(
        NOT_CHECKED,
      )
    },
  )

  test('a method whose value is no signed data', async () => {
    const [, start, end] = rangeIn(signed)
    const pdf = Buffer.from(
      overwrittenInPlace(signed, 'adbe.pkcs7.detached', 'adbe.x509.rsa_sha1 '),
    )
    const value = `04820100${'11'.repeat(256)}`
    pdf.write(value.padEnd(Number(end) - Number(start) - 2, '0'), Number(start) + 1, 'latin1')
    expect(await judged(pdf)).toMatchObject(NOT_CHECKED)
  })

  test('one whose names are written with numbers for letters', async () => {
    const byName = (await contract((pdf) => {
      const value = pdf.context.obj({
        Type: 'Sig',
        Filter: 'Adobe.PPKLite',
        ByteRange: [0, 1, 2, 3],
      })
      pdf.catalog.set(
        PDFName.of('AcroForm'),
        pdf.context.obj({ Fields: [{ FT: 'Sig', T: PDFString.of('A'), V: value }] }),
      )
    })) as Uint8Array
    const escaped = Buffer.from(
      Buffer.from(byName)
        .toString('latin1')
        .replace('/Type /Sig', '')
        .replace('/FT /Sig', '/FT /#53ig')
        .replace('/ByteRange', '/Byte#52ange')
        .replace('/Adobe.PPKLite', '/Adobe#2EPPKLite'),
      'latin1',
    )
    expect(await readPdfSignatures(escaped)).toHaveLength(1)
  })

  test('an unknown digest', async () => {
    const sha256 = '0609608648016503040201'
    const sha3 = '0609608648016503040208'
    const once = overwrittenInPlace(signed, sha256, sha3)
    const everywhere = overwrittenInPlace(once, sha256, sha3)
    expect(await judged(everywhere)).toMatchObject(NOT_CHECKED)
  })

  test('the ones of a filled form', async () => {
    const form = contract((pdf) => {
      const field = pdf.getForm().createTextField('name')
      field.addToPage(pdf.getPage(0))
      field.setText('Hong')
    })
    expect(await readPdfSignatures(await signedBy(alice, form))).toMatchObject([VALID])
  })

  test('one that only a page has', async () => {
    expect(await readPdfSignatures(overwrittenInPlace(signed, '/Fields', '/Fieldz'))).toHaveLength(
      1,
    )
  })

  test('the ones of a file with a password, without its texts', async () => {
    const start = /startxref\s+(\d+)\s+%%EOF\s*$/.exec(signed.toString('latin1'))![1]
    const encrypted = Buffer.concat([
      signed,
      Buffer.from(
        `trailer\n<< /Root 1 0 R /Size 99 /Prev ${start} /Encrypt << /Filter /Standard /V 1 /R 2 >> >>\nstartxref\n${signed.length}\n%%EOF\n`,
      ),
    ])
    expect(await readPdfSignatures(encrypted)).toMatchObject([
      { fieldName: 'Signature 1', reason: undefined, problems: ['document-changed-after-signing'] },
    ])
  })

  test('no rights that a form gives to its readers', async () => {
    const form = contract((pdf) =>
      pdf.catalog.set(
        PDFName.of('Perms'),
        pdf.context.obj({ UR3: { ByteRange: [0, 1, 2, 3], Filter: 'Adobe.PPKLite' } }),
      ),
    )
    expect(await readPdfSignatures(await form)).toEqual([])
  })

  test('nothing, when nothing is signed', async () => {
    expect(await readPdfSignatures(await contract())).toEqual([])
  })
})

describe('who is trusted', () => {
  const NOT_TRUSTED = { status: 'untrusted', problems: ['untrusted-issuer'], trusted: false }
  const verdictOn = async (signer: Identity) => judged(await signedBy(signer))
  const authority = (limits: object, usage: object = { keyCertSign: true }) => [
    { name: 'basicConstraints', critical: true, ...limits },
    { name: 'keyUsage', critical: true, ...usage },
  ]

  test('a person below an authority below the root', async () => {
    const office = issue('Office', root, authority({ cA: true, pathLenConstraint: 0 }))
    expect(await verdictOn(issue('Carol', office, PERSON))).toMatchObject(VALID)
  })

  test('nobody on their own word', async () => {
    expect(await verdictOn(issue('Mallory', null, PERSON))).toMatchObject({
      ...NOT_TRUSTED,
      problems: ['self-signed'],
    })
  })

  test('nobody below a root that is not on the list', async () => {
    const other = issue('Other Root', null, AUTHORITY)
    expect(await verdictOn(issue('Mallory', other, PERSON))).toMatchObject(NOT_TRUSTED)
  })

  test.each<[string, () => Identity]>([
    ['a person', () => alice],
    [
      'an authority that may not sign certificates',
      () => issue('Office', root, authority({ cA: true }, { cRLSign: true })),
    ],
    [
      'an authority too far below',
      () =>
        issue(
          'Branch',
          issue('Office', root, authority({ cA: true, pathLenConstraint: 0 })),
          AUTHORITY,
        ),
    ],
    [
      'an authority past its time',
      () => issue('Office', root, AUTHORITY, [daysFromNow(-60), daysFromNow(-1)]),
    ],
    [
      'an authority for some names only',
      () =>
        issue('Office', root, [
          ...AUTHORITY,
          { id: '2.5.29.30', critical: true, value: '\x30\x00' },
        ]),
    ],
    [
      'an authority with an unknown limit',
      () =>
        issue('Office', root, [...AUTHORITY, { id: '1.2.3.4', critical: true, value: '\x05\x00' }]),
    ],
  ])('nobody below %s', async (_name, issuer) => {
    expect(await verdictOn(issue('Mallory', issuer(), PERSON))).toMatchObject(NOT_TRUSTED)
  })

  const withUse = (use: string) =>
    issue('Dave', root, [...PERSON, { name: 'extKeyUsage', [use]: true }])
  test.each([
    ['e-mail', 'emailProtection'],
    ['signing documents (RFC 9336)', '1.3.6.1.5.5.7.3.36'],
    ['signing documents, by Adobe', '1.2.840.113583.1.1.5'],
    ['signing documents, by Microsoft', '1.3.6.1.4.1.311.10.3.12'],
  ])('a certificate for %s', async (_name, use) => {
    expect(await verdictOn(withUse(use))).toMatchObject(VALID)
  })
  test('no certificate for web sites alone', async () => {
    expect(await verdictOn(withUse('serverAuth'))).toMatchObject(NOT_TRUSTED)
  })

  test('the short way up, when a longer one breaks a limit', () => {
    const office = issue('Regional', root, authority({ cA: true, pathLenConstraint: 2 }))
    const middle = issue('Middle', office, AUTHORITY)
    const branch = issue('Branch', middle, AUTHORITY)
    const longWay = issue('Desk', branch, AUTHORITY)
    const shortWay = reissued(longWay, middle)
    const person = issue('Frank', longWay, PERSON)
    const [signer, ...others] = [person, longWay, shortWay, branch, middle, office, root].map(
      ({ certificate }) => new X509Certificate(forge.pki.certificateToPem(certificate)),
    )
    expect(pathToTrustedRoot(signer!, others, roots, new Date())).toHaveLength(5)
  })

  test('nobody past the end of the certificate, whatever time the signature claims', async () => {
    const past = issue('Erin', root, PERSON, [daysFromNow(-60), daysFromNow(-1)])
    const pdf = await signedBy(past, contract(), { signingTime: daysFromNow(-30) })
    expect(await judged(pdf)).toMatchObject({
      status: 'warning',
      problems: ['certificate-expired'],
      trusted: false,
    })
  })
  test('nobody before the certificate begins, whatever time the signature claims', async () => {
    const early = issue('Grace', root, PERSON, [daysFromNow(30), daysFromNow(60)])
    const pdf = await signedBy(early, contract(), { signingTime: daysFromNow(40) })
    expect(await judged(pdf)).toMatchObject({
      status: 'warning',
      problems: ['certificate-not-yet-valid'],
      trusted: false,
    })
  })
})
