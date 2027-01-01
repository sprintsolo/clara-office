import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { expect, test, type FrameLocator, type Page } from '@playwright/test'
import { PDFDocument } from 'pdf-lib'
import { pdfOf, stream, text } from '../../library/files/tests/pdfs'
import { encryptDocument, isPasswordOfOwner } from '../../pdf/lock'
import { partsOf } from '../pdf-parts'
import { accept, embed, outcome, received, refuseWith, visit } from './application'
import { linesOn, scanOf, scanStoredOnItsSide, WIDTH as SCAN_WIDTH } from '../scans'
import { collectDownloads, open } from './editor'
import { isReady, saver, tab, textOf, tool } from './pdf'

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

const notice = (place: Place) =>
  place.locator('.pdf-toast-notice').filter({ hasNotText: 'Recognizing scanned pages' })
const marks = (place: Place) => place.locator('.pdf-redaction-mark')
const question = (place: Place) => place.locator('.co-dialog')

async function takeTool(place: Place) {
  await tab(place, 'Annotate')
  await tool(place, 'Redact area')
}
type Box = { left: number; top: number; right: number; bottom: number }
async function mark(page: Page, place: Place, number: number, box: Box, widthOfPage: number) {
  const sheet = place.locator('.pdf-page').nth(number - 1)
  await sheet.scrollIntoViewIfNeeded()
  const { x, y, width } = (await sheet.locator('.pdf-redaction-layer').boundingBox())!
  const scale = width / widthOfPage
  const count = await marks(place).count()
  await page.mouse.move(x + box.left * scale, y + box.top * scale)
  await page.mouse.down()
  await page.mouse.move(x + box.right * scale, y + box.bottom * scale, { steps: 5 })
  await page.mouse.up()
  await expect(marks(place)).toHaveCount(count + 1)
}
const AROUND_NAME = { left: 96, top: HEIGHT - 214, right: 204, bottom: HEIGHT - 194 }
const markName = (page: Page, place: Place, number: number) =>
  mark(page, place, number, AROUND_NAME, WIDTH)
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
async function locked(file: Uint8Array): Promise<Uint8Array> {
  const document = await PDFDocument.load(file)
  const permissions = { printing: true, modifying: true, copying: true, annotating: true }
  encryptDocument(document, { userPassword: 'open', ownerPassword: 'owner', permissions })
  return document.save({ useObjectStreams: false })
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

test('found numbers are marked where a search shows them, and all their letters are redacted in a locked PDF', async ({
  page,
}) => {
  const lines = ['Illinois billing office: 010-1234-5678', 'Call 010-1234-5678 WORKING HOURS']
  const file = pdfOf(lines.map((words) => ({ drawing: text(words, 20, 200) })))
  const downloads = await start(page, await locked(file), 'open')
  await tool(page, 'Find sensitive info')
  await page.locator('.rb-drop button', { hasText: 'Phone numbers' }).click()
  await expect(page.getByText('Marked 2 item(s) for redaction.')).toBeVisible()
  await page.keyboard.press('ControlOrMeta+f')
  await page.locator('.pdf-search-input').fill('010-1234-5678')
  await expect(page.locator('.pdf-search-hit').first()).toBeVisible()
  const [marked, shown] = await page.evaluate(() =>
    ['.pdf-redaction-mark', '.pdf-search-hit'].map((name) => {
      const { x, y, width, height } = document.querySelector(name)!.getBoundingClientRect()
      return [x, y, width, height]
    }),
  )
  shown!.forEach((side, index) => expect(Math.abs(side - marked![index]!)).toBeLessThan(2))
  await page.keyboard.press('Escape')

  await applyAsCopy(page, 'contract-redacted')
  await expect.poll(() => downloads.length).toBe(1)
  const { texts } = await partsOf(await downloads[0]!.bytes, 'open')
  expect(texts.map((words) => words.replace(/[\s|]+/g, ' ').trim())).toEqual([
    'Illinois billing office:',
    'Call WORKING HOURS',
  ])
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

async function recognize(page: Page) {
  await tab(page, 'View')
  await tool(page, 'Recognize text')
  await page.getByRole('button', { name: 'Download and recognize' }).click()
}
const scanWith = async (...pictures: string[]) => new Uint8Array(await scanOf(...pictures))

test('a word is redacted on a scan whose words were recognized, and the other scan that shows it is named', async ({
  page,
}) => {
  const downloads = await start(page, await scanWith('table', 'table-turned-right'))
  await recognize(page)
  await expect(page.getByText('Recognized 2 of 2 scanned pages')).toBeVisible({ timeout: 90_000 })
  await tab(page, 'Annotate')
  const [word] = linesOn('table')
    .flat()
    .filter(({ text }) => text === '사무용')
  await mark(page, page, 1, word!, SCAN_WIDTH)
  await apply(page)
  await expect(page.getByText('Save other pending changes before applying')).toBeVisible()
  await expect(question(page)).toHaveCount(0)

  await saver(page)(async () => {
    await page.getByRole('button', { name: 'Menu', exact: true }).click()
    await page.getByRole('menuitem', { name: 'File', exact: true }).click()
    await page.getByRole('menuitem', { name: 'Save', exact: true }).click()
  })
  await expect(marks(page)).toHaveCount(1)
  await applyAsCopy(page, 'contract-redacted')
  await expect(
    page.getByText('The redacted text is still visible in other places. Pages: 2.'),
  ).toBeVisible()
  await expect(page.getByText('Save other pending changes before applying')).toHaveCount(0)
  const { texts } = await partsOf(await downloads.at(-1)!.bytes)
  expect(texts.map((words) => words.includes('사무용'))).toEqual([false, true])
  expect(texts[0]).toContain('의자')
})

async function pictureOfLines(page: Page, lines: readonly string[]): Promise<Buffer> {
  const font = new URL('../../pdf/ClaraSansKR-Regular.ttf.gz', import.meta.url)
  const letters = gunzipSync(readFileSync(font)).toString('base64')
  const picture = await page.evaluate(
    async ([letters, lines]) => {
      const font = new FontFace('Printed', `url(data:font/ttf;base64,${letters})`)
      document.fonts.add(await font.load())
      const canvas = document.createElement('canvas')
      ;[canvas.width, canvas.height] = [1700, 700]
      const context = canvas.getContext('2d')!
      context.fillStyle = 'white'
      context.fillRect(0, 0, canvas.width, canvas.height)
      context.fillStyle = 'black'
      context.font = '32px Printed'
      lines.forEach((words, row) => context.fillText(words, 120, 250 + 42 * row))
      return canvas.toDataURL('image/png').split(',')[1]!
    },
    [letters, lines] as const,
  )
  return Buffer.from(picture, 'base64')
}

for (const [how, scan, isSavedFirst] of [
  ['after the recognized words were saved', scanOf, true],
  ['before they are saved, on a page that was scanned on its side', scanStoredOnItsSide, false],
] as const)
  test(`a number found between close Korean lines is redacted without them, ${how}`, async ({
    page,
  }) => {
    const [above, below] = [
      '납품 장소와 기간은 아래와 같이 정한다',
      '계약 금액은 삼백만원이며 부가세는 별도로 한다',
    ]
    const lines = [above, '전화:010-1234-5678 번호로 연락 바랍니다', below]
    const downloads = await start(
      page,
      new Uint8Array(await scan(await pictureOfLines(page, lines))),
    )
    await recognize(page)
    await expect(page.getByText('Recognized 1 of 1 scanned pages')).toBeVisible({ timeout: 90_000 })
    const save = saver(page)
    if (isSavedFirst) await save()
    await tab(page, 'Annotate')
    await tool(page, 'Find sensitive info')
    await page.locator('.rb-drop button', { hasText: 'Phone numbers' }).click()
    await expect(page.getByText('Marked 1 item(s) for redaction.')).toBeVisible()
    if (!isSavedFirst) await save()
    const wordsOf = async (file: Uint8Array) => (await textOf(file, 1)).split(/\s+/).filter(Boolean)
    const before = await wordsOf(await downloads.at(-1)!.bytes)
    await applyAsCopy(page, 'contract-redacted')
    await expect.poll(() => downloads.at(-1)!.name).toBe('contract-redacted.pdf')
    const after = await wordsOf(await downloads.at(-1)!.bytes)
    expect(before.filter((word) => !after.includes(word))).toEqual([expect.stringContaining('010')])
    expect(after.join('')).not.toMatch(/\d/)
  })

for (const [letters, share] of [
  ['narrow', 0.6],
  ['wide', 1.5],
] as const)
  test(`nothing of a number printed in ${letters} letters stays in the picture of a scan`, async ({
    page,
  }) => {
    const { picture, ink } = await page.evaluate((share) => {
      const canvas = document.createElement('canvas')
      ;[canvas.width, canvas.height] = [1190, 400]
      const context = canvas.getContext('2d')!
      context.fillStyle = 'white'
      context.fillRect(0, 0, canvas.width, canvas.height)
      context.fillStyle = 'black'
      context.font = '48px Arial, sans-serif'
      context.setTransform(share, 0, 0, 1, 200, 200)
      const { width, actualBoundingBoxAscent: height } = context.measureText('010-1234-5678')
      context.fillText('010-1234-5678', 0, 0)
      const ink = { left: 200, top: 200 - height, right: 200 + width * share, bottom: 200 }
      return { picture: canvas.toDataURL('image/png').split(',')[1]!, ink }
    }, share)
    const downloads = await start(
      page,
      new Uint8Array(await scanOf(Buffer.from(picture, 'base64'))),
    )
    await recognize(page)
    await expect(page.getByText('Recognized 1 of 1 scanned pages')).toBeVisible({ timeout: 90_000 })
    await saver(page)()
    await tab(page, 'Annotate')
    await tool(page, 'Find sensitive info')
    await page.locator('.rb-drop button', { hasText: 'Phone numbers' }).click()
    await expect(page.getByText('Marked 1 item(s) for redaction.')).toBeVisible()
    await applyAsCopy(page, 'contract-redacted')
    await expect.poll(() => downloads.at(-1)!.name).toBe('contract-redacted.pdf')
    await expect(marks(page)).toHaveCount(0)
    const shareInBlack = () =>
      page
        .locator('.pdf-page canvas')
        .first()
        .evaluate((canvas: HTMLCanvasElement, { left, top, right, bottom }) => {
          const scale = canvas.width / 1190
          const [width, height] = [(right - left) * scale, (bottom - top) * scale]
          const { data } = canvas
            .getContext('2d')!
            .getImageData(left * scale, top * scale, width, height)
          const isBlack = (_: number, index: number) => index % 4 === 0 && data[index]! < 40
          return (4 * data.filter(isBlack).length) / data.length
        }, ink)
    await expect.poll(shareInBlack).toBe(1)
  })

for (const work of ['text recognition', 'conversion'] as const)
  test(`the progress of a ${work} covers nothing of the notice of a redaction in a narrow window`, async ({
    page,
  }) => {
    const document = await PDFDocument.load(pdfOf([withName, withName]))
    const scans = await PDFDocument.load(
      await scanWith('small-print', 'small-print', 'small-print'),
    )
    const copies = await document.copyPages(scans, scans.getPageIndices())
    copies.forEach((copy) => document.addPage(copy))
    await start(page, await document.save())
    await markName(page, page, 1)
    await applyAsCopy(page, 'contract-redacted')
    await expect(notice(page)).toHaveCount(1)
    await page.setViewportSize({ width: 420, height: 900 })
    if (work === 'text recognition') await recognize(page)
    else {
      await tab(page, 'Home')
      await tool(page, 'PDF Converter')
      await page.getByRole('menuitem', { name: 'PDF to Word' }).click()
      await question(page).getByRole('button', { name: 'Save', exact: true }).click()
      await page.getByRole('button', { name: 'Download and recognize' }).click()
    }
    const progress = page.locator('.pdf-toast', { hasText: 'Recognizing scanned pages' })
    await expect(progress).toBeVisible({ timeout: 30_000 })
    const [above, below] = [await progress.boundingBox(), await notice(page).boundingBox()]
    expect(above!.y + above!.height).toBeLessThan(below!.y)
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
  const downloads = await start(page, await locked(pdfOf([withName])), 'open')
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
