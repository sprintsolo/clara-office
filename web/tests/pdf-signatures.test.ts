import type { PDFDocument } from 'pdf-lib'
import { beforeAll, describe, expect, test, vi } from 'vitest'
import { collectSignatureFields, readPdfSignatures } from '../pdf/signatures'
import {
  AUTHORITY,
  contract,
  daysFromNow,
  fingerprintOf,
  issue,
  overwritten,
  PERSON,
  signedBy,
  type Identity,
} from './signed-pdfs'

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

  test('a changed byte inside is no valid signature', async () => {
    expect(
      await judged(overwritten(signed, '/MediaBox [ 0 0 400', '/MediaBox [ 0 0 401')),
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
    const changed = overwritten(signed, '0'.repeat(20), '> /Reason (More) <00', middle)
    expect(await judged(changed)).toMatchObject({ ...DAMAGED, coversWholeDocument: false })
  })
})

describe('what cannot be read or checked is listed', () => {
  const inSecond = (old: string, next: string) =>
    overwritten(signedTwice, old, next, signedTwice.lastIndexOf('/ByteRange'))

  test('a damaged range', async () => {
    expect(await judged(overwritten(signed, '/ByteRange', '/ByteRangX'))).toMatchObject(DAMAGED)
  })

  test('a damaged value, next to a good one', async () => {
    expect(await readPdfSignatures(inSecond('/Contents <30', '/Contents <31'))).toMatchObject([
      { problems: ['document-changed-after-signing'], trusted: true },
      DAMAGED,
    ])
  })

  test('damaged certificates, next to a good signature', async () => {
    const from = signedTwice.lastIndexOf('/Contents <')
    const certificate = signedTwice.toString('latin1').toLowerCase().indexOf('a0030201', from)
    for (let at = certificate; at < certificate + 1200; at += 34) {
      const damaged = Buffer.from(signedTwice)
      damaged.write('ff', at, 'latin1')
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

  test.each(['adbe.pkcs7.detachex', 'adbe.x509.rsa.sha1x'])(
    'the unknown method %s',
    async (name) => {
      expect(await judged(overwritten(signed, 'adbe.pkcs7.detached', name))).toMatchObject(
        NOT_CHECKED,
      )
    },
  )

  test('an unknown digest', async () => {
    const sha256 = '0609608648016503040201'
    const sha3 = '0609608648016503040208'
    const once = overwritten(signed, sha256, sha3)
    const everywhere = overwritten(once, sha256, sha3)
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
    expect(await readPdfSignatures(overwritten(signed, '/Fields', '/Fieldz'))).toHaveLength(1)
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

  test('a certificate for e-mail, and none for web sites alone', async () => {
    const withUse = (use: object) =>
      issue('Dave', root, [...PERSON, { name: 'extKeyUsage', ...use }])
    expect(await verdictOn(withUse({ emailProtection: true }))).toMatchObject(VALID)
    expect(await verdictOn(withUse({ serverAuth: true }))).toMatchObject(NOT_TRUSTED)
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
})
