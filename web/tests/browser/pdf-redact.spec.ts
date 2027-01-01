import { expect, test, type FrameLocator, type Page } from '@playwright/test'
import { PDFDocument } from 'pdf-lib'
import { pdfOf, stream, text } from '../../library/files/tests/pdfs'
import { encryptDocument, isPasswordOfOwner } from '../../pdf/lock'
import { partsOf } from '../pdf-parts'
import { accept, embed, outcome, received, refuseWith, visit } from './application'
import { collectDownloads, open } from './editor'
import { isReady, tab, tool } from './pdf'

type Place = Page | FrameLocator

const NAME = 'Harriet Blackwood'
const [WIDTH, HEIGHT] = [400, 300]
const withName = { drawing: text(NAME, 100, 200) }
const unseen = { drawing: `BT /F 12 Tf 3 Tr 100 200 Td (${NAME}) Tj ET` }
const attached = (name: string, content: string | Buffer) =>
  [
    [
      `<< /Type /Filespec /F (${name}) /UF (${name}) /EF << /F 101 0 R >> >>`,
      stream(content, '/Type /EmbeddedFile'),
    ],
    `/Names << /EmbeddedFiles << /Names [(${name}) 100 0 R] >> >>`,
  ] as const

const notice = (place: Place) => place.locator('.pdf-toast-notice')
const marks = (place: Place) => place.locator('.pdf-redaction-mark')
const question = (place: Place) => place.locator('.co-dialog')

async function takeTool(place: Place) {
  await tab(place, 'Annotate')
  await tool(place, 'Redact area')
}
async function markName(page: Page, place: Place, number: number) {
  const sheet = place.locator('.pdf-page').nth(number - 1)
  const areas = sheet.locator('.pdf-redaction-layer')
  await sheet.scrollIntoViewIfNeeded()
  const { x, y, width, height } = (await areas.boundingBox())!
  const at = (right: number, up: number) =>
    [x + (right / WIDTH) * width, y + (1 - up / HEIGHT) * height] as const
  const count = await marks(place).count()
  await page.mouse.move(...at(96, 214))
  await page.mouse.down()
  await page.mouse.move(...at(204, 194), { steps: 5 })
  await page.mouse.up()
  await expect(marks(place)).toHaveCount(count + 1)
}
async function start(page: Page, file: Uint8Array, password?: string) {
  page.on('dialog', (dialog) => void dialog.accept())
  await open(page, 'pdf', 'contract.pdf', Buffer.from(file), '', 'en')
  if (password) {
    await page.locator('.pdf-pwd-dialog input').fill(password)
    await page.keyboard.press('Enter')
  }
  await isReady(page)
  await takeTool(page)
  return collectDownloads(page)
}
const apply = (place: Place) => tool(place, 'Apply redactions')
async function applyAsCopy(place: Place, name: string) {
  await apply(place)
  await expect(question(place).locator('input')).toHaveValue(name)
  await question(place).getByRole('button', { name: 'Save', exact: true }).click()
}

test('a name is redacted on two pages in one go, and the pages where it is left are listed', async ({
  page,
}) => {
  const file = pdfOf(
    [withName, withName, withName, unseen],
    ...attached('pay.csv', `name;pay\n${NAME};48500`),
  )
  const downloads = await start(page, file)
  await markName(page, page, 1)
  await markName(page, page, 2)
  await applyAsCopy(page, 'contract-redacted')
  await expect(notice(page).locator('span')).toHaveText(
    [
      'The redacted text is still visible in other places. Pages: 3.',
      'The redacted text is still in the file as text that cannot be seen. Pages: 4.',
      'Attached files removed because they contained the redacted text: 1.',
    ].join('\n'),
  )
  await notice(page).getByRole('button').click()
  await expect(marks(page)).toHaveCount(0)
  expect(downloads.map(({ name }) => name)).toEqual(['contract-redacted.pdf'])
  expect(await partsOf(await downloads[0]!.bytes)).toMatchObject({
    texts: ['', '', NAME, NAME],
    attachments: [],
  })

  await markName(page, page, 3)
  await markName(page, page, 4)
  await apply(page)
  await expect.poll(() => downloads.length).toBe(2)
  await expect(notice(page)).toHaveCount(0)
  expect(downloads[1]!.name).toBe('contract-redacted.pdf')
  expect((await partsOf(await downloads[1]!.bytes)).texts).toEqual(['', '', '', ''])
})

test('the search for numbers of identity cards marks them, and they are redacted', async ({
  page,
}) => {
  const numbers = ['ID 536-22-8145', 'Order 536-228-145', 'ID 219-09-9999']
  const file = pdfOf(numbers.map((number) => ({ drawing: text(number, 100, 200) })))
  const downloads = await start(page, file)
  await tool(page, 'Find sensitive info')
  await page.locator('.rb-drop button', { hasText: 'US Social Security numbers' }).click()
  await expect(page.getByText('Marked 2 item(s) for redaction.')).toBeVisible()
  await applyAsCopy(page, 'contract-redacted')
  await expect.poll(() => downloads.length).toBe(1)
  const { texts } = await partsOf(await downloads[0]!.bytes)
  expect(texts.map((words) => words.trim())).toEqual(['ID', 'Order 536-228-145', 'ID'])
})

test('the notices of a redaction and of GenOffice cover nothing of each other in a narrow window', async ({
  page,
}) => {
  const form = ['<< /Fields [] /XFA 101 0 R >>', stream('<xdp:xdp/>')]
  const downloads = await start(page, pdfOf([withName, withName], form, '/AcroForm 100 0 R'))
  await markName(page, page, 1)
  await applyAsCopy(page, 'contract-redacted')
  await expect.poll(() => downloads.length).toBe(1)
  await page.setViewportSize({ width: 420, height: 900 })
  await expect(notice(page)).toHaveCount(3)
  const gaps = async () => {
    const boxes = await Promise.all((await notice(page).all()).map((one) => one.boundingBox()))
    const inOrder = boxes.map((box) => box!).sort((one, other) => one.y - other.y)
    return inOrder.slice(1).map((box, index) => box.y - inOrder[index]!.y - inOrder[index]!.height)
  }
  await expect.poll(async () => Math.min(...(await gaps()))).toBeGreaterThan(0)
  for (const one of await notice(page).all()) {
    await expect(one).toBeInViewport({ ratio: 1 })
    await expect(one.getByRole('button')).toBeInViewport({ ratio: 1 })
  }
})

test('a file that cannot be cleaned is not saved, and stays open with its marks', async ({
  page,
}) => {
  const picture = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 1, 2, 3])
  const downloads = await start(page, pdfOf([withName], ...attached('scan.png', picture)))
  await markName(page, page, 1)
  await applyAsCopy(page, 'contract-redacted')
  await expect(question(page)).toContainText('Could not save the PDF copy')
  await expect(question(page)).toContainText('Check: attached file “scan.png”.')
  await question(page).getByRole('button', { name: 'OK' }).click()
  await expect(marks(page)).toHaveCount(1)
  await expect(page.locator('.textLayer span', { hasText: NAME })).toHaveCount(1)
  expect(downloads).toHaveLength(0)
})

test('a locked PDF gives a copy with the same lock', async ({ page }) => {
  const document = await PDFDocument.load(pdfOf([withName]))
  const permissions = { printing: true, modifying: true, copying: true, annotating: true }
  encryptDocument(document, { userPassword: 'open', ownerPassword: 'owner', permissions })
  const downloads = await start(page, await document.save({ useObjectStreams: false }), 'open')
  await markName(page, page, 1)
  await applyAsCopy(page, 'contract-redacted')
  await expect.poll(() => downloads.length).toBe(1)
  const redacted = await downloads[0]!.bytes
  expect(await isPasswordOfOwner(redacted, 'owner')).toBe(true)
  expect((await partsOf(redacted, 'open')).texts).toEqual([''])
})

test('an application gets the copy under a name of its own', async ({ page, baseURL }) => {
  page.on('dialog', (dialog) => void dialog.accept())
  await visit(page)
  const given = { name: 'contract.pdf', bytes: Buffer.from(pdfOf([withName, withName])) }
  const frame = await embed(page, baseURL!, 'pdf', given)
  expect(await outcome(page)).toBe('opened')
  await isReady(frame)
  await takeTool(frame)
  await markName(page, frame, 1)
  await refuseWith(page, 'The shelf is full')
  await applyAsCopy(frame, 'contract-redacted')
  await expect(question(frame)).toContainText('The shelf is full')
  await question(frame).getByRole('button', { name: 'OK' }).click()
  await expect(marks(frame)).toHaveCount(1)

  await accept(page)
  await applyAsCopy(frame, 'contract-redacted')
  await expect(marks(frame)).toHaveCount(0)
  const copies = await received(page)
  expect(copies).toMatchObject([{ kind: 'document', name: 'contract-redacted.pdf' }])
  expect((await partsOf(copies[0]!.bytes)).texts).toEqual(['', NAME])
})
