import { expect, test } from 'vitest'
import { decryptDocument, encryptDocument } from '../../apps/pdf/src/main/pdf-crypt'
import { applySaveRequest, extractPagesBytes } from '../../apps/pdf/src/main/save-pdf'
import { listPageImages } from '../../apps/pdf/src/main/image-edit'
import { validateTextEdits } from '../../apps/pdf/src/main/text-edit'
import { edited, everythingAllowed, readWith, REFUSED, sample, withAttachment } from './locked-pdfs'

const OPEN = { userPassword: 'open' }
const saveAs = (file: Uint8Array) =>
  applySaveRequest(
    file,
    edited({
      decryption: OPEN,
      encryption: { ...OPEN, ownerPassword: 'open', permissions: everythingAllowed },
      protectionDirty: false,
    }),
  )

test('GenOffice saves no edit of a PDF whose trailer has the lock itself', async () => {
  const file = sample('form-lock-aes-256.pdf')
  expect(await readWith(file)).toBe(REFUSED)
  await expect(saveAs(file)).rejects.toThrow('encrypted')
})

test('GenOffice saves a locked PDF without an ID so that no password opens it', async () => {
  const { bytes } = await saveAs(sample('form-lock-without-id.pdf'))
  for (const password of [undefined, 'open', 'owner'])
    expect(await readWith(bytes, password)).toBe(REFUSED)
})

test('GenOffice does not unlock a PDF with an attachment that it has saved', async () => {
  const document = await withAttachment('the attached bytes\n')
  encryptDocument(document, { ...OPEN, permissions: everythingAllowed })
  const file = await document.save({ useObjectStreams: false })
  await expect(decryptDocument(file, 'open')).rejects.toThrow('could not decrypt stream')
})

test('GenOffice takes no page out of a locked PDF, and does not look into it', async () => {
  const file = sample('form-locked.pdf')
  await expect(extractPagesBytes(file, [0])).rejects.toThrow('encrypted')
  await expect(listPageImages(file)).rejects.toThrow('could not load')
  await expect(validateTextEdits(file, [])).rejects.toThrow('could not load')
})
