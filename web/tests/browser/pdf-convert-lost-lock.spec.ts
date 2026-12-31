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

/** The newest list of objects does not name the lock, and the end of the file does not name a list. */
function withLostLock(file: Buffer): Buffer {
  const text = file.toString('latin1')
  const [, trailer] = /trailer\s*<<([^]*)>>\s*startxref/.exec(text)!
  const [root] = /\/Root \d+ \d+ R/.exec(trailer!)!
  const list = (number: number, entries: string) =>
    `\n${number} 0 obj\n<<${entries}/Type/XRef/W[1 1 1]/Index[0 1]/Length 3>>\nstream\n\0\0\0\nendstream\nendobj`
  const lists = list(9998, trailer!) + list(9999, `/Size 1${root}`)
  const objects = text.slice(0, text.lastIndexOf('xref\n0 '))
  return Buffer.from(`${objects}${lists}\nstartxref\n0\n%%EOF\n`, 'latin1')
}

/** ISO 32000-2, 7.3.5: a name may have any letter as its number. */
const withLockSpelledOut = (file: Buffer): Buffer =>
  Buffer.from(file.toString('latin1').replace('/Encrypt ', '/#45ncrypt '), 'latin1')

for (const [kind, hide, password] of [
  ['opens with a password and hides its lock', withLostLock, 'open'],
  ['opens without a password and hides its lock', withLostLock, ''],
  ['opens without a password and spells its lock out', withLockSpelledOut, ''],
] as const)
  test(`a PDF that ${kind} is not converted`, async ({ page }) => {
    const downloads = collectDownloads(page)
    const file = hide(await withoutRightToCopy(password))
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
