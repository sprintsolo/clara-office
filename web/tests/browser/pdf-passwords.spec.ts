import { expect, test, type Page } from '@playwright/test'
import { PDFDocument } from 'pdf-lib'
import { getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { encryptDocument } from '../../../apps/pdf/src/main/pdf-crypt'
import { collectDownloads, open, sample } from './editor'
import { draw, goTo, isReady, tab, tool } from './pdf'

const CHANGEABLE = { file: sample('form-locked.pdf'), user: 'open', owner: 'owner' }
const ONLY_READABLE = { file: sample('contract-locked.pdf'), user: '열려라 café', owner: 'owner' }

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
async function applyPassword(page: Page, password: string) {
  const passwords = protection(page).locator('input[type=password]')
  await passwords.nth(0).fill(password)
  await passwords.nth(1).fill(password)
  await protection(page).getByRole('button', { name: 'Apply' }).click()
  await expect(protection(page)).toHaveCount(0)
}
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
    const values: string[] = []
    const required: string[] = []
    for (let number = 1; number <= pdf.numPages; number++)
      for (const annotation of await (await pdf.getPage(number)).getAnnotations()) {
        const { subtype, fieldValue } = annotation
        if (annotation.required) required.push(annotation.fieldName)
        kinds.push(subtype)
        if (typeof fieldValue === 'string') values.push(fieldValue)
      }
    const rights = await pdf.getPermissions()
    return { pages: pdf.numPages, kinds: kinds.sort(), values, required, rights }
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
  const problems = await openLocked(page, CHANGEABLE)
  await expect(question(page)).toBeVisible({ timeout: 30_000 })
  await expect(question(page).getByRole('alert')).toHaveCount(0)
  await answer(page, 'WRONG-one')
  await expect(question(page).getByRole('alert')).toHaveText(/Incorrect|Wrong/i)
  await answer(page, CHANGEABLE.user)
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
  const before = (await lockOf(CHANGEABLE.file, CHANGEABLE.user)) as { kinds: string[] }
  for (const password of [CHANGEABLE.user, CHANGEABLE.owner])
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
  await applyPassword(page, 'NEW-pw')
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
  const problems = await openLocked(page, ONLY_READABLE)
  await answer(page, ONLY_READABLE.user)
  await isReady(page)
  await expect(isReadOnly(page)).toBeVisible()

  await chooseFromFile(page, /^Enter Owner Password/)
  await answer(page, ONLY_READABLE.user)
  await expect(question(page).getByRole('alert')).toBeVisible()
  await question(page).getByRole('button', { name: 'Cancel' }).click()
  await expect(question(page)).toHaveCount(0)
  await expect(isReadOnly(page)).toBeVisible()

  await chooseFromFile(page, /^Enter Owner Password/)
  await answer(page, ONLY_READABLE.owner)
  await expect(isReadOnly(page)).toHaveCount(0)
  await isReady(page)
  await expect(isReadOnly(page)).toHaveCount(0)
  await drawBox(page)
  await save(page)
  await expect.poll(() => downloads.length).toBe(1)
  const saved = await downloads[0]!.bytes
  expect(await lockOf(saved)).toBe(REFUSED)
  const before = (await lockOf(ONLY_READABLE.file, ONLY_READABLE.user)) as { rights: unknown }
  expect(await lockOf(saved, ONLY_READABLE.user)).toMatchObject({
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
  await openProtection(page)
  const long = '가'.repeat(43)
  await passwords.nth(0).fill(long)
  await passwords.nth(1).fill(long)
  await protection(page).getByRole('button', { name: 'Apply' }).click()
  const refusal = page.locator('.co-dialog')
  await expect(refusal).toContainText('The password is too long')
  await refusal.getByRole('button').click()
  await expect(protection(page)).toBeVisible()
  await applyPassword(page, 'first')
  await save(page)
  await expect.poll(() => downloads.length).toBe(1)
  expect(await lockOf(await downloads[0]!.bytes)).toBe(REFUSED)
  expect(await lockOf(await downloads[0]!.bytes, 'first')).toMatchObject({ pages: 4 })

  await openProtection(page)
  await applyPassword(page, 'second')
  await save(page)
  await expect.poll(() => downloads.length).toBe(2)
  expect(await lockOf(await downloads[1]!.bytes, 'first')).toBe(REFUSED)
  expect(await lockOf(await downloads[1]!.bytes, 'second')).toMatchObject({ pages: 4 })

  await openProtection(page)
  await protection(page).getByRole('button', { name: 'Remove' }).click()
  await expect(protection(page)).toHaveCount(0)
  await save(page)
  await expect.poll(() => downloads.length).toBe(3)
  expect(await lockOf(await downloads[2]!.bytes)).toMatchObject({ pages: 4 })
})

test('who opened a PDF with the password of its readers does not change its protection', async ({
  page,
}) => {
  await openLocked(page, CHANGEABLE)
  await answer(page, CHANGEABLE.user)
  await isReady(page)
  await tab(page, 'Annotate')
  await expect(page.locator('button.rb-big', { hasText: /^Protect$/ })).toBeDisabled()
})

test('a page that is extracted from a locked PDF has its lock', async ({ page }) => {
  const downloads = collectDownloads(page)
  await openLocked(page, ONLY_READABLE)
  await answer(page, ONLY_READABLE.owner)
  await isReady(page)
  await page.locator('.pdf-thumb').nth(1).click({ button: 'right' })
  await page
    .getByText(/^Extract/)
    .first()
    .click()
  await expect.poll(() => downloads.length).toBe(1)
  const page2 = await downloads[0]!.bytes
  expect(await lockOf(page2)).toBe(REFUSED)
  for (const password of [ONLY_READABLE.user, ONLY_READABLE.owner])
    expect(await lockOf(page2, password)).toMatchObject({ pages: 1 })
})

test('a picture in a locked PDF is taken out', async ({ page }) => {
  const downloads = collectDownloads(page)
  await openLocked(page, ONLY_READABLE)
  await answer(page, ONLY_READABLE.owner)
  await isReady(page)
  await goTo(page, 3)
  await tab(page, 'Edit')
  await tool(page, 'Edit images?')
  await page.locator('.pdf-imgedit-hit').first().click()
  await page.keyboard.press('Delete')
  await save(page)
  await expect.poll(() => downloads.length).toBe(1)
  expect(await picturesOn(3, ONLY_READABLE.file, ONLY_READABLE.user)).toBe(1)
  expect(await picturesOn(3, await downloads[0]!.bytes, ONLY_READABLE.user)).toBe(0)
})

test('Save As copies a locked PDF with its lock', async ({ page }) => {
  const downloads = collectDownloads(page)
  await openLocked(page, CHANGEABLE)
  await answer(page, CHANGEABLE.user)
  await isReady(page)
  await chooseFromFile(page, /^Save As/)
  await page.locator('.co-dialog input').fill('copy')
  await page.locator('.co-dialog').getByRole('button', { name: 'Save', exact: true }).click()
  await expect.poll(() => downloads.map(({ name }) => name)).toEqual(['copy.pdf'])
  expect(Buffer.compare(await downloads[0]!.bytes, CHANGEABLE.file)).toBe(0)
})

test('limits for the readers need a password of the owner that is another one', async ({
  page,
}) => {
  const downloads = collectDownloads(page)
  await openLocked(page, { file: sample('contract.pdf') })
  await isReady(page)
  await openProtection(page)
  const passwords = protection(page).locator('input[type=password]')
  const mayPrint = protection(page).getByRole('checkbox', { name: 'Print' })
  const apply = protection(page).getByRole('button', { name: 'Apply' })
  const refusal = page.locator('.co-dialog')
  await passwords.nth(0).fill('reader')
  await passwords.nth(1).fill('reader')
  await mayPrint.uncheck()
  for (const owner of ['', 'reader']) {
    await passwords.nth(2).fill(owner)
    await apply.click()
    await expect(refusal).toContainText('These limits would stop nobody')
    await refusal.getByRole('button').click()
    await expect(passwords.nth(0)).toHaveValue('reader')
    await expect(mayPrint).not.toBeChecked()
  }
  await passwords.nth(2).fill('owner')
  await apply.click()
  await expect(protection(page)).toHaveCount(0)
  await save(page)
  await expect.poll(() => downloads.length).toBe(1)
  const saved = await downloads[0]!.bytes

  await openLocked(page, { file: saved })
  await answer(page, 'reader')
  await isReady(page)
  await page.keyboard.press('ControlOrMeta+p')
  await expect(refusal).toContainText('This PDF cannot be printed')
})

test('a password that nobody could type again is not set', async ({ page }) => {
  await openLocked(page, { file: sample('contract.pdf') })
  await isReady(page)
  await openProtection(page)
  const passwords = protection(page).locator('input[type=password]')
  const inParts = '암호'.normalize('NFD')
  await passwords.nth(0).fill(inParts)
  await passwords.nth(1).fill(inParts)
  await protection(page).getByRole('button', { name: 'Apply' }).click()
  const refusal = page.locator('.co-dialog')
  await expect(refusal).toContainText('The password has letters that cannot be typed')
  await expect(refusal).not.toContainText(inParts)
  await refusal.getByRole('button').click()
  await expect(passwords.nth(0)).toHaveValue(inParts)
})

test('a password that is set while a save runs is in the next save', async ({ page }) => {
  let release = () => {}
  const fontMayCome = new Promise<void>((resolve) => (release = resolve))
  const fontIsAskedFor = page.waitForRequest(/ClaraSansKR/)
  await page.route(/ClaraSansKR/, async (route) => {
    await fontMayCome
    await route.continue()
  })
  const downloads = collectDownloads(page)
  await openLocked(page, { file: sample('form.pdf') })
  await isReady(page)
  await page.getByTitle('name', { exact: true }).fill('홍길동')
  await openProtection(page)
  const passwords = protection(page).locator('input[type=password]')
  await passwords.nth(0).fill('first')
  await passwords.nth(1).fill('first')
  await save(page)
  await fontIsAskedFor
  await protection(page).getByRole('button', { name: 'Apply' }).click()
  release()
  await expect(protection(page)).toHaveCount(0)
  await expect.poll(() => downloads.length).toBe(1)
  await save(page)
  await expect.poll(() => downloads.length).toBe(2)
  const saved = await downloads[1]!.bytes
  expect(await lockOf(saved)).toBe(REFUSED)
  expect(await lockOf(saved, 'first')).toMatchObject({
    values: expect.arrayContaining(['홍길동']),
  })
})

test('a password that is set while the pages change is in the next save', async ({ page }) => {
  const downloads = collectDownloads(page)
  await openLocked(page, { file: sample('form.pdf') })
  await isReady(page)
  await tab(page, 'Pages')
  await tool(page, 'Page size')
  await page.evaluate(() => {
    const { pdfApi } = window as unknown as {
      pdfApi: Record<string, (...args: unknown[]) => Promise<unknown>>
    }
    const mayRead = new Promise((resolve) => addEventListener('may-read', resolve, { once: true }))
    for (const name of ['readFile', 'readFileChunk']) {
      const read = pdfApi[name]!
      pdfApi[name] = async (...args) => {
        document.body.dataset.isRead = 'true'
        await mayRead
        return read(...args)
      }
    }
  })
  await page.getByRole('button', { name: 'A3', exact: true }).click()
  await expect(page.locator('body')).toHaveAttribute('data-is-read', 'true')
  await openProtection(page)
  const passwords = protection(page).locator('input[type=password]')
  await passwords.nth(0).fill('first')
  await passwords.nth(1).fill('first')
  await protection(page).getByRole('button', { name: 'Apply' }).click()
  await page.evaluate(() => dispatchEvent(new Event('may-read')))
  const heightOfPage = () =>
    page
      .locator('.pdf-page')
      .first()
      .evaluate(({ clientHeight, clientWidth }) => clientHeight / clientWidth)
  await expect.poll(heightOfPage).toBeCloseTo(420 / 297, 1)
  await expect(protection(page)).toHaveCount(0)
  await save(page)
  await expect.poll(() => downloads.length).toBe(1)
  const saved = await downloads[0]!.bytes
  expect(await lockOf(saved)).toBe(REFUSED)
  expect(await lockOf(saved, 'first')).toMatchObject({ pages: 1 })
})

test('a field that is changed in the form designer is saved with the lock', async ({ page }) => {
  const downloads = collectDownloads(page)
  await openLocked(page, CHANGEABLE)
  await answer(page, CHANGEABLE.user)
  await isReady(page)
  await tab(page, 'Form Design')
  expect(await lockOf(CHANGEABLE.file, CHANGEABLE.user)).toMatchObject({ required: ['name'] })
  await page.locator('.pdf-formdesign-field[title="name"]').click()
  const settings = page.locator('.pdf-formdesign-props')
  await settings.getByLabel('Required').uncheck()
  await settings.getByRole('button', { name: 'Done' }).click()
  await expect(settings).toHaveCount(0)
  await save(page)
  await expect.poll(() => downloads.length).toBe(1)
  const saved = await downloads[0]!.bytes
  expect(await lockOf(saved)).toBe(REFUSED)
  for (const password of [CHANGEABLE.user, CHANGEABLE.owner])
    expect(await lockOf(saved, password)).toMatchObject({ required: [] })
})

test('edits that went into an extracted page are given up, too', async ({ page }) => {
  const downloads = collectDownloads(page)
  await openLocked(page, CHANGEABLE)
  await answer(page, CHANGEABLE.user)
  await isReady(page)
  await drawBox(page)
  await tab(page, 'Pages')
  await tool(page, 'Extract page')
  await page.getByRole('dialog').getByRole('button', { name: 'OK' }).click()
  await expect.poll(() => downloads.length).toBe(1)
  await chooseFromFile(page, /^Enter Owner Password/)
  await answer(page, CHANGEABLE.owner)
  await page.locator('.co-dialog').getByRole('button', { name: "Don't Save" }).click()
  await expect(page.getByText('Unsaved', { exact: true })).toHaveCount(0)
  await isReady(page)
  await chooseFromFile(page, /^Save As/)
  await page.locator('.co-dialog input').fill('copy')
  await page.locator('.co-dialog').getByRole('button', { name: 'Save', exact: true }).click()
  await expect.poll(() => downloads.length).toBe(2)
  expect(Buffer.compare(await downloads[1]!.bytes, CHANGEABLE.file)).toBe(0)
})

test('the password of the owner is asked for before edits are given up', async ({ page }) => {
  const downloads = collectDownloads(page)
  await openLocked(page, CHANGEABLE)
  await answer(page, CHANGEABLE.user)
  await isReady(page)
  await drawBox(page)
  const box = page.locator('.pdf-page').first().locator('svg rect')
  const drawn = await box.count()
  expect(drawn).toBeGreaterThan(0)
  const aboutEdits = page.locator('.co-dialog')

  await chooseFromFile(page, /^Enter Owner Password/)
  await question(page).getByRole('button', { name: 'Cancel' }).click()
  await expect(aboutEdits).toHaveCount(0)
  await chooseFromFile(page, /^Enter Owner Password/)
  await answer(page, CHANGEABLE.owner)
  await aboutEdits.getByRole('button', { name: 'Cancel' }).click()
  await expect(box).toHaveCount(drawn)

  await chooseFromFile(page, /^Enter Owner Password/)
  await answer(page, CHANGEABLE.owner)
  await aboutEdits.getByRole('button', { name: "Don't Save" }).click()
  await isReady(page)
  await expect(box).toHaveCount(0)
  await tab(page, 'Annotate')
  await expect(page.locator('button.rb-big', { hasText: /^Protect$/ })).toBeEnabled()
  expect(downloads).toHaveLength(0)
})

test('who may only read a PDF can take out its attachment, and not remove it', async ({ page }) => {
  const plain = await PDFDocument.load(sample('contract.pdf'))
  await plain.attach(Buffer.from('attached'), 'data.txt', { mimeType: 'text/plain' })
  await plain.flush()
  const permissions = { printing: true, modifying: false, copying: true, annotating: false }
  encryptDocument(plain, { userPassword: 'open', ownerPassword: 'owner', permissions })
  await openLocked(page, { file: await plain.save({ useObjectStreams: false }) })
  await answer(page, 'open')
  await isReady(page)
  await tab(page, 'View')
  await tool(page, 'Attachments')
  await expect(page.locator('.pdf-attachment', { hasText: 'data.txt' })).toBeVisible()
  await expect(page.locator('.pdf-attachments-add')).toBeHidden()
  await expect(page.getByRole('button', { name: 'Remove' })).toHaveCount(0)
})

test('a locked PDF is printed by who may print it, and no unlocked file leaves the page', async ({
  page,
}) => {
  const downloads = collectDownloads(page)
  await openLocked(page, ONLY_READABLE)
  await answer(page, ONLY_READABLE.user)
  await isReady(page)
  await page.evaluate(() => {
    window.print = () => document.body.setAttribute('data-printing', '')
  })
  await page.keyboard.press('ControlOrMeta+p')
  await page.getByRole('dialog').locator('.btn-primary').click()
  await expect(page.locator('body[data-printing]')).toHaveCount(1, { timeout: 30_000 })
  const paper = await PDFDocument.load(await page.pdf({ preferCSSPageSize: true }))
  expect(paper.getPageCount()).toBe(4)
  await page.evaluate(() => dispatchEvent(new Event('afterprint')))
  await expect(page.locator('.pdf-print-root')).toHaveCount(0)
  expect(downloads).toHaveLength(0)
})

test('a PDF that only its owner may print is not printed by its readers', async ({ page }) => {
  const plain = await PDFDocument.load(sample('contract.pdf'))
  const permissions = { printing: false, modifying: true, copying: true, annotating: true }
  encryptDocument(plain, { userPassword: 'open', ownerPassword: 'owner', permissions })
  await openLocked(page, { file: await plain.save({ useObjectStreams: false }) })
  await answer(page, 'open')
  await isReady(page)
  await page.keyboard.press('ControlOrMeta+p')
  const refusal = page.locator('.co-dialog')
  await expect(refusal).toContainText('This PDF cannot be printed')
  await expect(page.locator('.pdf-print-dialog')).toHaveCount(0)
  await refusal.getByRole('button').click()

  await chooseFromFile(page, /^Enter Owner Password/)
  await answer(page, 'owner')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await isReady(page)
  await page.keyboard.press('ControlOrMeta+p')
  await expect(page.getByRole('dialog').locator('.btn-primary')).toBeEnabled()
})
