import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'
import { TRUSTED_ROOTS } from '../../pdf/trusted-roots'
import { AUTHORITY, certificateFile, fingerprintOf, issue, PASSWORD, PERSON } from '../certificates'
import { contract, overwrittenInPlace, signedBy } from '../signed-pdfs'
import { collectDownloads, open, sample } from './editor'
import { checkCertificate, chooseCertificate, isReady, signAs, signing, startSigning } from './pdf'

const root = issue('Test Root', null, AUTHORITY)
const alice = issue('Alice Example', root, PERSON)
const bob = issue('Bob Example', root, PERSON)
const NAME = 'contract.pdf'

const [aRootOfTheList] = TRUSTED_ROOTS.keys()
const putTestRootInPlaceOfOneOnTheList = (page: Page) =>
  page.context().route(/\/assets\/pdf-worker-main-.*\.js$/, async (route) => {
    const response = await route.fetch()
    const code = await response.text()
    expect(code).toContain(aRootOfTheList)
    await route.fulfill({ response, body: code.replace(aRootOfTheList!, fingerprintOf(root)) })
  })

async function openPdf(page: Page, bytes: Uint8Array, name = NAME) {
  const problems = await open(page, 'pdf', name, Buffer.from(bytes), '', 'en')
  await isReady(page)
  return problems
}

const question = (page: Page) => page.locator('.co-dialog')
const banner = (page: Page) => page.locator('.pdf-sig-banner')
async function cards(page: Page) {
  await banner(page).getByRole('button', { name: 'View signatures' }).click()
  const list = page.locator('.pdf-sig-dialog .sig-card')
  await expect(list.first()).toBeVisible()
  return list
}

test('two people sign, one with a visible signature, and both stay valid', async ({ page }) => {
  await putTestRootInPlaceOfOneOnTheList(page)
  const sent: string[] = []
  page.on('request', (request) => {
    if (request.postData() !== null) sent.push(request.url())
  })
  const downloads = collectDownloads(page)
  const original = await contract()
  const problems = await openPdf(page, original)
  await expect(banner(page)).toHaveCount(0)

  await startSigning(page)
  await expect(signing(page).getByText('System certificate store')).toHaveCount(0)
  await chooseCertificate(page, page, 'alice.p12', certificateFile(alice))
  await checkCertificate(page, 'not the password')
  await expect(signing(page).getByRole('alert')).toContainText('The certificate password is wrong')
  await checkCertificate(page)
  await expect(signing(page).getByText('Alice Example')).toBeVisible()
  await signAs(page, 'signed')
  await expect(signing(page)).toHaveCount(0)
  await expect(banner(page)).toContainText('Signature is valid')

  await startSigning(page)
  await chooseCertificate(page, page, 'bob.pfx', certificateFile(bob))
  await checkCertificate(page)
  await signing(page).getByLabel('Show the signature on a page').uncheck()
  await signAs(page, 'signed twice')
  await expect(signing(page)).toHaveCount(0)

  expect(downloads.map(({ name }) => name)).toEqual(['signed.pdf', 'signed twice.pdf'])
  const [once, twice] = await Promise.all(downloads.map(({ bytes }) => bytes))
  expect(once!.subarray(0, original.length).equals(original)).toBe(true)
  expect(twice!.subarray(0, once!.length).equals(once!)).toBe(true)

  const list = await cards(page)
  await expect(list).toHaveCount(2)
  await expect(list.first()).toContainText('Signed by Alice Example')
  await expect(list.first()).toContainText('the signed part is unchanged')
  await expect(list.first()).toContainText('Page 1')
  await expect(list.last()).toContainText('Signed by Bob Example')
  await expect(list.last().locator('.sig-verdict')).toHaveText('Valid')
  await expect(page.getByText(/list of root certificates that Mozilla trusts/)).toBeVisible()

  const stored = JSON.stringify(await page.context().storageState({ indexedDB: true }))
  expect(stored).not.toContain(PASSWORD)
  expect(stored).not.toMatch(/alice|bob\.pfx/i)
  expect(sent).toEqual([])
  expect(problems).toEqual([])
})

test('a good, a changed and a damaged signature are told apart', async ({ page }) => {
  await putTestRootInPlaceOfOneOnTheList(page)
  const good = await signedBy(alice)
  const verdict = async (name: string, bytes: Buffer) => {
    await openPdf(page, bytes, name)
    const list = await cards(page)
    await expect(list).toHaveCount(1)
    return list.innerText()
  }
  expect(await verdict('good.pdf', good)).toMatch(/Signed by Alice Example[^]*\nValid\n[^]*reaches/)
  const changed = await verdict('changed.pdf', overwrittenInPlace(good, '[ 0 0 400', '[ 0 0 401'))
  expect(changed).toMatch(/\nInvalid\n[^]*The document was changed after signing/)
  const later = await verdict('later.pdf', Buffer.concat([good, Buffer.from('% a note\n')]))
  expect(later).toMatch(/\nNeeds your attention\n[^]*the signed part is unchanged/)
  const damaged = await verdict(
    'damaged.pdf',
    overwrittenInPlace(good, '/Contents <30', '/Contents <31'),
  )
  expect(damaged).toMatch(/\nInvalid\n[^]*damaged or malformed/)
  const unknown = await verdict(
    'unknown.pdf',
    overwrittenInPlace(good, 'adbe.pkcs7.detached', 'adbe.pkcs7.detachex'),
  )
  expect(unknown).toMatch(/\nNeeds your attention\n[^]*cannot be checked here/)
})

test('a signer below no root of the list is not trusted', async ({ page }) => {
  await openPdf(page, await signedBy(alice))
  await expect(banner(page)).toContainText('Signature intact, signer not trusted')
  await expect(await cards(page)).toContainText('No valid chain')
})

test('a filled form is signed', async ({ page }) => {
  await putTestRootInPlaceOfOneOnTheList(page)
  await openPdf(
    page,
    await contract((pdf) => {
      const field = pdf.getForm().createTextField('name')
      field.addToPage(pdf.getPage(0), { x: 40, y: 100 })
      field.setText('Hong')
    }),
  )
  await startSigning(page)
  await chooseCertificate(page, page, 'alice.p12', certificateFile(alice))
  await checkCertificate(page)
  await expect(signing(page).getByText('Alice Example')).toBeVisible()
  await signAs(page, 'signed')
  await expect(banner(page)).toContainText('Signature is valid')
})

test('what cannot sign says why', async ({ page }, info) => {
  await openPdf(page, await contract())
  await startSigning(page)
  await chooseCertificate(page, page, 'broken.p12', Buffer.from('not a certificate'))
  await checkCertificate(page)
  await expect(signing(page).getByRole('alert')).toContainText('is not a valid PKCS#12 certificate')

  const openssl = (...args: string[]) => execFileSync('openssl', args, { stdio: 'pipe' })
  const [key, certificate, file] = ['key', 'certificate', 'file'].map((each) =>
    info.outputPath(each),
  ) as [string, string, string]
  openssl('ecparam', '-name', 'prime256v1', '-genkey', '-noout', '-out', key)
  openssl('req', '-x509', '-new', '-key', key, '-subj', '/CN=Curve', '-out', certificate)
  openssl(
    ...['pkcs12', '-export', '-inkey', key, '-in', certificate, '-out', file],
    ...['-passout', `pass:${PASSWORD}`],
  )
  await chooseCertificate(page, page, 'curve.p12', readFileSync(file))
  await checkCertificate(page)
  await expect(signing(page).getByRole('alert')).toContainText(
    'Only RSA certificates are supported',
  )
  await expect(signing(page).getByRole('button', { name: /Sign and save/ })).toBeDisabled()
})

test('a PDF that only its owner may change is refused, and stays as it was', async ({ page }) => {
  const downloads = collectDownloads(page)
  await openPdf(page, sample('owner-password.pdf'))
  await startSigning(page)
  await chooseCertificate(page, page, 'alice.p12', certificateFile(alice))
  await checkCertificate(page)
  await expect(signing(page).getByText('Alice Example')).toBeVisible()
  await signAs(page, 'signed')
  await expect(signing(page).getByRole('alert')).toContainText('Encrypted PDFs cannot be signed')
  expect(downloads).toEqual([])
})

test('a PDF whose author allowed no changes is refused before a certificate is chosen', async ({
  page,
}) => {
  await openPdf(page, await signedBy(alice, contract(), { certifyLevel: 1 }))
  await startSigning(page)
  await signing(page)
    .getByRole('button', { name: /Choose certificate/ })
    .click()
  await expect(question(page)).toContainText('One more signature would break that certification')
  await question(page).getByRole('button', { name: 'OK' }).click()
  await expect(signing(page).getByText('No certificate chosen')).toBeVisible()
})
