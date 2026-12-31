import { expect, test, type Page } from '@playwright/test'
import { PDFDocument } from 'pdf-lib'
import { getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { encryptDocument } from '../../../apps/pdf/src/main/pdf-crypt'
import { collectDownloads, open, sample } from './editor'
import { draw, goTo, isReady, tab, tool } from './pdf'

/** Both are locked by other programs: one lets its reader change it, and the other does not. */
const FORM = { file: sample('form-locked.pdf'), user: 'open', owner: 'owner' }
const CONTRACT = { file: sample('contract-locked.pdf'), user: '열려라 café', owner: 'owner' }

const question = (page: Page) => page.getByRole('dialog', { name: 'This PDF is encrypted' })
async function answer(page: Page, password: string) {
  await question(page).locator('input').fill(password)
  await page.keyboard.press('Enter')
}
const openLocked = (page: Page, { file }: { file: Uint8Array }) =>
  open(page, 'pdf', 'locked.pdf', Buffer.from(file), '', 'en')
const isReadOnly = (page: Page) => page.locator('.tb-readonly')
async function chooseFromFile(page: Page, entry: string | RegExp) {
  await page.getByRole('button', { name: 'Menu', exact: true }).click()
  await page.getByRole('menuitem', { name: 'File', exact: true }).click()
  await page.getByRole('menuitem', { name: entry }).click()
}
const save = (page: Page) => page.keyboard.press('ControlOrMeta+s')
const drawBox = (page: Page) => draw(page, page, 'Rectangle', [0.6, 0.6], [0.8, 0.7])

const protection = (page: Page) => page.locator('.pdf-protect-dialog')
async function openProtection(page: Page) {
  await tab(page, 'Annotate')
  await tool(page, 'Protect')
  await expect(protection(page)).toBeVisible()
}

async function lockOf(file: Uint8Array, password?: string) {
  const loading = getDocument({ data: new Uint8Array(file), password, verbosity: 0 })
  try {
    const pdf = await loading.promise
    const kinds: string[] = []
    for (let number = 1; number <= pdf.numPages; number++)
      for (const { subtype } of await (await pdf.getPage(number)).getAnnotations())
        kinds.push(subtype)
    return { pages: pdf.numPages, kinds: kinds.sort(), rights: await pdf.getPermissions() }
  } catch (error) {
    return (error as Error).name
  } finally {
    await loading.destroy()
  }
}
async function picturesOn(number: number, file: Uint8Array, password: string) {
  const loading = getDocument({ data: new Uint8Array(file), password, verbosity: 0 })
  const { fnArray } = await (await (await loading.promise).getPage(number)).getOperatorList()
  await loading.destroy()
  return fnArray.filter((operator) => operator === OPS.paintImageXObject).length
}
const REFUSED = 'PasswordException'

function recordAllSaidAndKept(page: Page) {
  const heard: string[] = []
  page.on('console', (message) => heard.push(message.text()))
  page.on('request', (request) => heard.push(request.url(), request.postData() ?? ''))
  return async () =>
    [
      ...heard,
      page.url(),
      await page.evaluate(() =>
        JSON.stringify([{ ...localStorage }, { ...sessionStorage }, document.title]),
      ),
    ].join('\n')
}

test('a locked PDF is asked about, edited and saved twice, and keeps both passwords', async ({
  page,
}) => {
  const downloads = collectDownloads(page)
  const problems = await openLocked(page, FORM)
  await expect(question(page)).toBeVisible({ timeout: 30_000 })
  await expect(question(page).getByRole('alert')).toHaveCount(0)
  await answer(page, 'WRONG-one')
  await expect(question(page).getByRole('alert')).toHaveText(/Incorrect|Wrong/i)
  await answer(page, FORM.user)
  await isReady(page)
  await expect(isReadOnly(page)).toHaveCount(0)

  for (const round of [1, 2]) {
    await drawBox(page)
    await save(page)
    await expect.poll(() => downloads.length).toBe(round)
  }
  const saved = await downloads[1]!.bytes
  expect(await lockOf(saved)).toBe(REFUSED)
  expect(await lockOf(saved, 'WRONG-one')).toBe(REFUSED)
  const before = (await lockOf(FORM.file, FORM.user)) as { kinds: string[] }
  for (const password of [FORM.user, FORM.owner])
    expect(await lockOf(saved, password)).toMatchObject({
      kinds: ['Square', 'Square', ...before.kinds],
    })
  expect(problems).toEqual([])
})

test('no password is in a message, an address or what the browser keeps', async ({ page }) => {
  const plain = await PDFDocument.load(sample('contract.pdf'))
  const permissions = { printing: true, modifying: true, copying: true, annotating: true }
  encryptDocument(plain, { userPassword: 'READER-pw', ownerPassword: 'OWNER-pw', permissions })
  const downloads = collectDownloads(page)
  const allSaidAndKept = recordAllSaidAndKept(page)
  await openLocked(page, { file: await plain.save({ useObjectStreams: false }) })
  await answer(page, 'WRONG-pw')
  await expect(question(page).getByRole('alert')).toBeVisible()
  await answer(page, 'READER-pw')
  await isReady(page)
  await chooseFromFile(page, /^Enter Owner Password/)
  await answer(page, 'OWNER-pw')
  await isReady(page)
  await openProtection(page)
  const passwords = protection(page).locator('input[type=password]')
  await passwords.nth(0).fill('NEW-pw')
  await passwords.nth(1).fill('NEW-pw')
  await protection(page).getByRole('button', { name: 'Apply' }).click()
  await save(page)
  await expect.poll(() => downloads.length).toBe(1)
  expect(await lockOf(await downloads[0]!.bytes, 'NEW-pw')).toMatchObject({ pages: 4 })
  const all = await allSaidAndKept()
  expect(all).toContain('/pdf.html')
  expect(all).not.toMatch(/(WRONG|READER|OWNER|NEW)-pw/)
})

test('a PDF that its owner forbids to change is only read, until the owner opens it', async ({
  page,
}) => {
  const downloads = collectDownloads(page)
  const problems = await openLocked(page, CONTRACT)
  await answer(page, CONTRACT.user)
  await isReady(page)
  await expect(isReadOnly(page)).toBeVisible()

  await chooseFromFile(page, /^Enter Owner Password/)
  await answer(page, CONTRACT.user)
  await expect(question(page).getByRole('alert')).toBeVisible()
  await question(page).getByRole('button', { name: 'Cancel' }).click()
  await expect(question(page)).toHaveCount(0)
  await expect(isReadOnly(page)).toBeVisible()

  await chooseFromFile(page, /^Enter Owner Password/)
  await answer(page, CONTRACT.owner)
  await expect(isReadOnly(page)).toHaveCount(0)
  await isReady(page)
  await expect(isReadOnly(page)).toHaveCount(0)
  await drawBox(page)
  await save(page)
  await expect.poll(() => downloads.length).toBe(1)
  const saved = await downloads[0]!.bytes
  expect(await lockOf(saved)).toBe(REFUSED)
  const before = (await lockOf(CONTRACT.file, CONTRACT.user)) as { rights: unknown }
  expect(await lockOf(saved, CONTRACT.user)).toMatchObject({
    kinds: expect.arrayContaining(['Square']),
    rights: before.rights,
  })
  expect(problems).toEqual([])
})

test('a PDF that opens without a password is changed by its owner only', async ({ page }) => {
  const plain = await PDFDocument.load(sample('contract.pdf'))
  const permissions = { printing: true, modifying: false, copying: true, annotating: false }
  encryptDocument(plain, { userPassword: '', ownerPassword: 'owner', permissions })
  const downloads = collectDownloads(page)
  await openLocked(page, { file: await plain.save({ useObjectStreams: false }) })
  await isReady(page)
  await expect(isReadOnly(page)).toBeVisible()
  await chooseFromFile(page, /^Enter Owner Password/)
  await answer(page, 'owner')
  await expect(isReadOnly(page)).toHaveCount(0)
  await isReady(page)
  await expect(isReadOnly(page)).toHaveCount(0)
  await drawBox(page)
  await save(page)
  await expect.poll(() => downloads.length).toBe(1)
  const rights = (await lockOf(await downloads[0]!.bytes)) as { rights: number[] }
  expect(rights).toMatchObject({ kinds: expect.arrayContaining(['Square']) })
  expect(rights.rights).not.toBeNull()
})

test('the owner sets, changes and removes the passwords, and a long one is refused', async ({
  page,
}) => {
  const downloads = collectDownloads(page)
  await openLocked(page, { file: sample('contract.pdf') })
  await isReady(page)
  const passwords = protection(page).locator('input[type=password]')
  const apply = protection(page).getByRole('button', { name: 'Apply' })
  await openProtection(page)
  const long = '가'.repeat(43)
  await passwords.nth(0).fill(long)
  await passwords.nth(1).fill(long)
  await apply.click()
  const refusal = page.locator('.co-dialog')
  await expect(refusal).toContainText('The password is too long')
  await refusal.getByRole('button').click()
  await expect(protection(page)).toBeVisible()
  await passwords.nth(0).fill('first')
  await passwords.nth(1).fill('first')
  await apply.click()
  await save(page)
  await expect.poll(() => downloads.length).toBe(1)
  expect(await lockOf(await downloads[0]!.bytes)).toBe(REFUSED)
  expect(await lockOf(await downloads[0]!.bytes, 'first')).toMatchObject({ pages: 4 })

  await openProtection(page)
  await passwords.nth(0).fill('second')
  await passwords.nth(1).fill('second')
  await apply.click()
  await save(page)
  await expect.poll(() => downloads.length).toBe(2)
  expect(await lockOf(await downloads[1]!.bytes, 'first')).toBe(REFUSED)
  expect(await lockOf(await downloads[1]!.bytes, 'second')).toMatchObject({ pages: 4 })

  await openProtection(page)
  await protection(page).getByRole('button', { name: 'Remove' }).click()
  await save(page)
  await expect.poll(() => downloads.length).toBe(3)
  expect(await lockOf(await downloads[2]!.bytes)).toMatchObject({ pages: 4 })
})

test('who opened a PDF with the password of its readers does not change its protection', async ({
  page,
}) => {
  await openLocked(page, FORM)
  await answer(page, FORM.user)
  await isReady(page)
  await tab(page, 'Annotate')
  await expect(page.locator('button.rb-big', { hasText: /^Protect$/ })).toBeDisabled()
})

test('a page that is extracted from a locked PDF has its lock', async ({ page }) => {
  const downloads = collectDownloads(page)
  await openLocked(page, CONTRACT)
  await answer(page, CONTRACT.owner)
  await isReady(page)
  await page.locator('.pdf-thumb').nth(1).click({ button: 'right' })
  await page
    .getByText(/^Extract/)
    .first()
    .click()
  await expect.poll(() => downloads.length).toBe(1)
  const page2 = await downloads[0]!.bytes
  expect(await lockOf(page2)).toBe(REFUSED)
  for (const password of [CONTRACT.user, CONTRACT.owner])
    expect(await lockOf(page2, password)).toMatchObject({ pages: 1 })
})

test('a picture in a locked PDF is taken out', async ({ page }) => {
  const downloads = collectDownloads(page)
  await openLocked(page, CONTRACT)
  await answer(page, CONTRACT.owner)
  await isReady(page)
  await goTo(page, 3)
  await tab(page, 'Edit')
  await tool(page, 'Edit images?')
  await page.locator('.pdf-imgedit-hit').first().click()
  await page.keyboard.press('Delete')
  await save(page)
  await expect.poll(() => downloads.length).toBe(1)
  expect(await picturesOn(3, CONTRACT.file, CONTRACT.user)).toBe(1)
  expect(await picturesOn(3, await downloads[0]!.bytes, CONTRACT.user)).toBe(0)
})

test('Save As copies a locked PDF with its lock', async ({ page }) => {
  const downloads = collectDownloads(page)
  await openLocked(page, FORM)
  await answer(page, FORM.user)
  await isReady(page)
  await chooseFromFile(page, /^Save As/)
  await page.locator('.co-dialog input').fill('copy')
  await page.locator('.co-dialog').getByRole('button', { name: 'Save', exact: true }).click()
  await expect.poll(() => downloads.map(({ name }) => name)).toEqual(['copy.pdf'])
  expect(Buffer.compare(await downloads[0]!.bytes, FORM.file)).toBe(0)
})
