import { expect, test } from '@playwright/test'
import { PDFDocument } from 'pdf-lib'
import { encryptDocument } from '../../../apps/pdf/src/main/pdf-crypt'
import { collectDownloads, open, sample } from './editor'
import { isReady, tab, tool } from './pdf'

async function withoutRightToCopy(userPassword: string): Promise<Buffer> {
  const document = await PDFDocument.load(sample('contract.pdf'))
  const permissions = { printing: true, modifying: true, copying: false, annotating: true }
  encryptDocument(document, { userPassword, ownerPassword: 'owner', permissions })
  return Buffer.from(await document.save({ useObjectStreams: false }))
}

/** The newest list of objects does not name the lock, and the end of the file does not name the list. */
function withLostLock(file: Buffer): Buffer {
  const root = /\/Root (\d+ \d+ R)/.exec(file.toString('latin1'))![1]
  const list = `9999 0 obj\n<</Type/XRef/Size 1/Root ${root}/W[1 1 1]/Length 3>>\nstream\n\0\0\0\nendstream\nendobj`
  const end = `\n${list}\nstartxref\n${10 * file.length}\n%%EOF\n`
  return Buffer.concat([file, Buffer.from(end, 'latin1')])
}

for (const [opening, password] of [
  ['with a password', 'open'],
  ['without a password', ''],
] as const)
  test(`a PDF that opens ${opening} and hides its lock is not converted`, async ({ page }) => {
    const downloads = collectDownloads(page)
    const file = withLostLock(await withoutRightToCopy(password))
    await open(page, 'pdf', 'locked.pdf', file, '', 'en')
    if (password) {
      await page.locator('input[type=password]').fill(password)
      await page.keyboard.press('Enter')
    }
    await isReady(page)
    await tab(page, 'Home')
    await tool(page, 'PDF Converter')
    await page.getByRole('menuitem', { name: 'PDF to Word' }).click()
    const dialog = page.locator('dialog.co-dialog')
    const refusal = dialog.filter({ hasText: 'encryption' })
    const save = dialog.getByRole('button', { name: 'Save', exact: true })
    await expect(refusal.or(save)).toBeVisible()
    if (await save.isVisible()) await save.click()
    await expect(refusal).toBeVisible()
    expect(downloads).toEqual([])
  })
