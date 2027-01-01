import { readFileSync } from 'node:fs'
import { expect, test, type FrameLocator, type Page } from '@playwright/test'
import { strFromU8, unzipSync } from 'fflate'
import { embed, outcome, received, refuseWith, visit } from './application'
import { collectDownloads, open, sample } from './editor'
import { correct, draw, isReady, note, tab, textOf, tool } from './pdf'

const CONTRACT = sample('contract.pdf')
const WORDS = [
  '물품 공급 계약서',
  '삼십 일 안에 대금을 지급하고',
  'Total price: 12,500,000 KRW',
  '의자',
  'Signatures',
]
const FORBIDDEN = { file: sample('contract-locked.pdf'), user: '열려라 café', owner: 'owner' }
const LOCKED = { file: sample('form-locked.pdf'), user: 'open' }

type Place = Page | FrameLocator
type Format = 'Word' | 'Excel' | 'PPT' | 'Markdown' | 'HTML'
const dialog = (place: Place) => place.locator('dialog.co-dialog')
const press = (place: Place, name: string) =>
  dialog(place).getByRole('button', { name, exact: true }).click()
const progress = (place: Place) => place.locator('.co-conversion')
async function choose(place: Place, format: Format) {
  await tab(place, 'Home')
  await tool(place, 'PDF Converter')
  await place.getByRole('menuitem', { name: `PDF to ${format}` }).click()
}
async function convert(place: Place, format: Format) {
  await choose(place, format)
  await expect(dialog(place)).toContainText('Save as')
  await press(place, 'Save')
}

const text = (markup: string) => markup.replace(/<[^>]+>/g, '')
const isPicture = (name: string) => /\.(png|jpe?g)$/.test(name)
function officeFile(bytes: Uint8Array) {
  const parts = unzipSync(bytes)
  const markup = Object.entries(parts)
    .filter(([name]) => name.endsWith('.xml'))
    .map(([, part]) => strFromU8(part))
    .join('\n')
  return { markup, text: text(markup), pictures: Object.keys(parts).filter(isPicture).length }
}
const openPdf = (page: Page, file: Buffer = CONTRACT, name = 'contract.pdf') =>
  open(page, 'pdf', name, Buffer.from(file), '', 'en')
const enter = async (page: Page, password: string) => {
  await page.locator('input[type=password]').fill(password)
  await page.keyboard.press('Enter')
}
const requestsTo = (page: Page, part: string) => {
  const found: string[] = []
  page.context().on('request', (request) => {
    if (request.url().includes(part)) found.push(request.url())
  })
  return found
}

test('a Korean PDF becomes a file for Word, Excel, PowerPoint, Markdown and the web', async ({
  page,
}) => {
  const [converter, word] = [requestsTo(page, 'pdf-converter'), requestsTo(page, '/docs')]
  const downloads = collectDownloads(page)
  const problems = await openPdf(page)
  await isReady(page)
  expect(converter).toEqual([])

  const made = async (format: Format, name: string) => {
    const count = downloads.length
    await convert(page, format)
    await expect.poll(() => downloads.length, { timeout: 30_000 }).toBe(count + 1)
    expect(downloads[count]!.name).toBe(name)
    return downloads[count]!.bytes
  }
  const readMessage = async (message: string) => {
    await expect(dialog(page)).toContainText(message)
    await press(page, 'OK')
  }
  const docx = officeFile(await made('Word', 'contract.docx'))
  for (const words of WORDS) expect(docx.text).toContain(words)
  expect(docx.markup.match(/<w:tbl>/g)).toHaveLength(1)
  expect(docx.pictures).toBe(2)
  await readMessage('Some pages were exported as images')

  const xlsx = officeFile(await made('Excel', 'contract.xlsx'))
  for (const words of WORDS) expect(xlsx.text).toContain(words)
  expect(xlsx.text).toContain('Turned page')

  const pptx = officeFile(await made('PPT', 'contract.pptx'))
  for (const words of WORDS) expect(pptx.text).toContain(words)
  expect(pptx.markup.match(/<a:tbl>/g)).toHaveLength(1)
  expect(pptx.pictures).toBe(2)
  await readMessage('Some pages were exported as images')
  expect(word).toEqual([])

  const files = unzipSync(await made('Markdown', 'contract.zip'))
  const markdown = strFromU8(files['contract.md']!)
  for (const words of WORDS) expect(markdown).toContain(words)
  expect(markdown).toMatch(/\| *Desk *\| *10 *\|/)
  const pictures = Object.keys(files).filter(isPicture)
  expect(pictures).toHaveLength(2)
  for (const name of pictures) expect(markdown).toContain(`(${name})`)
  await readMessage('Some content is missing from the Markdown')
  expect(word).not.toEqual([])
  expect(page.frames()).toHaveLength(1)

  const html = (await made('HTML', 'contract.html')).toString()
  for (const words of WORDS) expect(text(html)).toContain(words)
  expect(html.match(/<table/g)).toHaveLength(1)
  expect(html.match(/<img[^>]+src="data:image/g)).toHaveLength(2)
  await readMessage('Some pages were exported as images')
  expect(page.frames()).toHaveLength(1)
  await expect(progress(page)).toHaveCount(0)
  expect(problems).toEqual([])
})

test('edits that are not saved are in the new file, and stay unsaved', async ({ page }) => {
  const downloads = collectDownloads(page)
  await openPdf(page)
  await isReady(page)
  await correct(page, page, 'Total price', 'Total price: 99,000 KRW')
  await page.keyboard.press('Enter')
  await note(page, page, [0.6, 0.7], 'Ask about this')
  await convert(page, 'Word')
  await expect.poll(() => downloads.length).toBe(1)
  expect(officeFile(await downloads[0]!.bytes).text).toContain('Total price: 99,000 KRW')
  await press(page, 'OK')

  await page.keyboard.press('ControlOrMeta+s')
  await expect.poll(() => downloads.length).toBe(2)
  expect(downloads[1]!.name).toBe('contract.pdf')
  expect(await textOf(await downloads[1]!.bytes, 1)).toContain('99,000')
})

test('a font that few computers have becomes the one of the same width that most have', async ({
  page,
}) => {
  const font = readFileSync(
    new URL('../../../apps/docs/src/renderer/fonts/LiberationSerif-Regular.ttf', import.meta.url),
  )
  await page.setContent(
    `<style>@font-face { font-family: Letter; src: url(data:font/ttf;base64,${font.toString('base64')}) }</style>
    <p style="font: 12pt Letter">The first trays go in at half past five.</p>`,
  )
  await page.evaluate(() => document.fonts.ready.then(() => {}))
  const letter = await page.pdf()

  const downloads = collectDownloads(page)
  await openPdf(page, letter, 'letter.pdf')
  await isReady(page)
  const widths = '**/LiberationSerif-*.ttf'
  await page.context().route(widths, (route) => route.fulfill({ status: 404, body: '' }))
  await convert(page, 'Word')
  await expect(dialog(page)).toContainText('could not be loaded')
  await press(page, 'OK')
  expect(downloads).toEqual([])

  await page.context().unroute(widths)
  await convert(page, 'Word')
  await expect.poll(() => downloads.length).toBe(1)
  const { markup } = officeFile(await downloads[0]!.bytes)
  expect(new Set(markup.match(/(?<=<w:rFonts w:ascii=")[^"]+/g))).toContain('Times New Roman')
  expect(markup).not.toContain('Liberation Serif')
})

test('the File menu converts, too', async ({ page }) => {
  const downloads = collectDownloads(page)
  await openPdf(page)
  await isReady(page)
  await page.getByRole('button', { name: 'Menu', exact: true }).click()
  await page.getByRole('menuitem', { name: 'File', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Export as Excel…' }).click()
  await press(page, 'Save')
  await expect.poll(() => downloads.map(({ name }) => name)).toEqual(['contract.xlsx'])
})

test('a PDF whose name does not end in .pdf gives a file with a name of its own', async ({
  page,
}) => {
  const downloads = collectDownloads(page)
  await page.route('**/Invoice*', (route) => route.fulfill({ body: CONTRACT }))
  await page.goto(`/pdf.html?lang=en&file=${encodeURIComponent('Invoice No.123')}`)
  await isReady(page)
  await convert(page, 'Word')
  await expect.poll(() => downloads.map(({ name }) => name)).toEqual(['Invoice No.123.docx'])
})

test('a scanned page becomes a picture, and the person is told', async ({ page }) => {
  const downloads = collectDownloads(page)
  await openPdf(page, sample('scanned.pdf'), 'scanned.pdf')
  await isReady(page)
  await convert(page, 'Word')
  await press(page, 'Keep as pictures')
  await expect.poll(() => downloads.length).toBe(1)
  expect(officeFile(await downloads[0]!.bytes).pictures).toBe(1)
  await expect(dialog(page)).toContainText('Scanned document detected')
})

test('a protected PDF is converted only after the person agreed to a file without a password', async ({
  page,
}) => {
  const downloads = collectDownloads(page)
  await openPdf(page, LOCKED.file, 'form.pdf')
  await enter(page, LOCKED.user)
  await isReady(page)
  await choose(page, 'Excel')
  await expect(dialog(page)).toContainText('The new file will have no password')
  await press(page, 'Cancel')
  await expect(dialog(page)).toHaveCount(0)

  await choose(page, 'Excel')
  await press(page, 'Convert')
  await expect(dialog(page)).toContainText('Save as')
  await press(page, 'Save')
  await expect.poll(() => downloads.map(({ name }) => name)).toEqual(['form.xlsx'])
  expect(officeFile(await downloads[0]!.bytes).text).toContain('Name')
})

test('a password that is not saved yet counts, and so does its removal', async ({ page }) => {
  await openPdf(page)
  await isReady(page)
  const protection = page.locator('.pdf-protect-dialog')
  await tab(page, 'Annotate')
  await tool(page, 'Protect')
  const passwords = protection.locator('input[type=password]')
  await passwords.nth(0).fill('first')
  await passwords.nth(1).fill('first')
  await protection.getByRole('button', { name: 'Apply' }).click()
  await expect(protection).toHaveCount(0)
  await choose(page, 'Word')
  await expect(dialog(page)).toContainText('The new file will have no password')
  await press(page, 'Cancel')

  await tab(page, 'Annotate')
  await tool(page, 'Protect')
  await protection.getByRole('button', { name: 'Remove' }).click()
  await expect(protection).toHaveCount(0)
  await choose(page, 'Word')
  await expect(dialog(page)).toContainText('Save as')
})

test('a PDF whose owner forbids copying is converted only for the owner', async ({ page }) => {
  const converter = requestsTo(page, 'pdf-converter')
  const downloads = collectDownloads(page)
  await openPdf(page, FORBIDDEN.file)
  await enter(page, FORBIDDEN.user)
  await isReady(page)
  for (const format of ['Word', 'Excel', 'PPT', 'Markdown', 'HTML'] as const) {
    await choose(page, format)
    await expect(dialog(page)).toContainText('The owner of this PDF does not allow copying')
    await expect(dialog(page)).toContainText('File > Enter Owner Password…')
    await press(page, 'OK')
  }
  expect(converter).toEqual([])
  expect(downloads).toEqual([])

  await page.getByRole('button', { name: 'Menu', exact: true }).click()
  await page.getByRole('menuitem', { name: 'File', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Enter Owner Password…' }).click()
  await enter(page, FORBIDDEN.owner)
  await isReady(page)
  await choose(page, 'Word')
  await press(page, 'Convert')
  await press(page, 'Save')
  await expect.poll(() => downloads.length).toBe(1)
  expect(officeFile(await downloads[0]!.bytes).text).toContain(WORDS[0])
})

for (const [part, file, format] of [
  ['PDFium', '**/pdfium-*.wasm', 'Excel'],
  ['Word editor', '**/docs.html*', 'Markdown'],
  ['code of the Word editor', '**/docs.worker-*.js', 'Markdown'],
  ['clock of the Word editor', '**/pdf-timers.worker-*.js', 'Markdown'],
] as const)
  test(`a download of the ${part} that fails is told, and the next one works`, async ({ page }) => {
    const downloads = collectDownloads(page)
    await openPdf(page)
    await isReady(page)
    await draw(page, page, 'Rectangle', [0.6, 0.6], [0.8, 0.7])
    await page.context().route(file, (route) => route.fulfill({ status: 404, body: '' }))
    await convert(page, format)
    await expect(dialog(page)).toContainText('could not be loaded', { timeout: 20_000 })
    await expect(progress(page)).toHaveCount(0)
    expect(page.frames()).toHaveLength(1)
    await press(page, 'OK')
    expect(downloads).toEqual([])

    await page.context().unroute(file)
    await convert(page, format)
    await expect.poll(() => downloads.length, { timeout: 30_000 }).toBe(1)
    if (format !== 'Excel') await press(page, 'OK')
    await page.keyboard.press('ControlOrMeta+s')
    await expect.poll(() => downloads.length).toBe(2)
    expect(downloads[1]!.name).toBe('contract.pdf')
  })

const CUT_SAVE = '\n9999 0 obj\n<</Length 4000 /Type /XObject>>\nstream\nabcdefgh'
test('a PDF whose last save was cut off is converted, but not when it is protected', async ({
  page,
}) => {
  const downloads = collectDownloads(page)
  await openPdf(page, Buffer.concat([CONTRACT, Buffer.from(CUT_SAVE)]))
  await isReady(page)
  await convert(page, 'Word')
  await expect.poll(() => downloads.length).toBe(1)
  expect(officeFile(await downloads[0]!.bytes).text).toContain(WORDS[0])
  await press(page, 'OK')

  await openPdf(page, Buffer.concat([FORBIDDEN.file, Buffer.from(CUT_SAVE)]))
  await enter(page, FORBIDDEN.user)
  await isReady(page)
  await choose(page, 'Word')
  await expect(dialog(page)).toContainText('encryption')
  expect(downloads).toHaveLength(1)
})

test('a person goes on typing while the PDF is converted', async ({ page }) => {
  await page.setContent('<p>The first trays go in at half past five.</p>')
  const letter = await page.pdf()
  const downloads = collectDownloads(page)
  await openPdf(page, letter, 'letter.pdf')
  await isReady(page)
  await draw(page, page, 'Note', [0.6, 0.6])
  const box = page.locator('.pdf-note-draft-box textarea')
  await convert(page, 'HTML')
  await box.click()
  let typed = ''
  while (downloads.length === 0) {
    await page.keyboard.type('and so on ')
    typed += 'and so on '
  }
  await expect(box).toHaveValue(typed)
})

test('the conversion ends in a tab behind another one', async ({ page }) => {
  await page.addInitScript(() => {
    if (window === top) return
    const { setTimeout, setInterval } = window
    const [throttled, never] = [60_000, 0]
    Object.assign(window, {
      setTimeout: (run: () => void, delay = 0) => setTimeout(run, Math.max(delay, throttled)),
      setInterval: (run: () => void, delay = 0) => setInterval(run, Math.max(delay, throttled)),
      requestAnimationFrame: () => never,
    })
  })
  const downloads = collectDownloads(page)
  await openPdf(page)
  await isReady(page)
  await convert(page, 'HTML')
  await expect.poll(() => downloads.length, { timeout: 25_000 }).toBe(1)
  expect(text((await downloads[0]!.bytes).toString())).toContain('Signatures')
})

test('a Word editor that does not finish is stopped with a message', async ({ page }) => {
  await page.clock.install()
  await openPdf(page)
  await isReady(page)
  await page.context().route('**/docs.worker-*.js', () => {})
  await convert(page, 'HTML')
  await expect.poll(() => page.frames().length).toBe(2)
  await expect(progress(page)).toBeVisible()
  await page.clock.runFor(300_000)
  await expect(dialog(page)).toContainText('took too long')
  expect(page.frames()).toHaveLength(1)
})

test('an application may hide the editor while it converts', async ({ page, baseURL }) => {
  await visit(page)
  const document = { name: 'contract.pdf', bytes: CONTRACT }
  const frame = await embed(page, baseURL!, 'pdf', document, { language: 'en' })
  await isReady(frame)
  const html = async (index: number) => {
    await expect
      .poll(async () => (await received(page)).length, { timeout: 25_000 })
      .toBe(index + 1)
    await press(frame, 'OK')
    return Buffer.from((await received(page))[index]!.bytes).toString()
  }
  await convert(frame, 'HTML')
  const seen = await html(0)

  const editor = page.locator('#editor')
  const show = (display: string) =>
    editor.evaluate(
      (element, display) => void ((element as HTMLElement).style.display = display),
      display,
    )
  await convert(frame, 'HTML')
  await show('none')
  await page.waitForTimeout(6000)
  expect(await received(page)).toHaveLength(1)
  await show('')
  expect(await html(1)).toBe(seen)

  await convert(frame, 'HTML')
  await expect.poll(() => page.frames().length, { intervals: [50] }).toBe(3)
  await show('none')
  await page.waitForTimeout(1200)
  await show('')
  expect(await html(2)).toBe(seen)
})

test('the application gets what is made as an export, also while the PDF is only viewed', async ({
  page,
  baseURL,
}) => {
  await visit(page)
  const document = { name: 'contract.pdf', bytes: CONTRACT }
  const frame = await embed(page, baseURL!, 'pdf', document, { mode: 'viewing', language: 'en' })
  expect(await outcome(page)).toBe('opened')
  await isReady(frame)
  await convert(frame, 'Word')
  await expect.poll(async () => (await received(page)).length).toBe(1)
  expect((await received(page))[0]).toMatchObject({ kind: 'export', name: 'contract.docx' })
  await press(frame, 'OK')

  await convert(frame, 'Markdown')
  const sets = () =>
    page.evaluate(() =>
      window.receivedSets.map(({ name, files }) => [name, files.map((file) => file.name).sort()]),
    )
  await expect
    .poll(sets, { timeout: 30_000 })
    .toEqual([
      ['contract', ['contract.md', 'contract_files/image1.png', 'contract_files/image2.png']],
    ])
  await press(frame, 'OK')

  await refuseWith(page, 'The folder is full')
  await convert(frame, 'Excel')
  await expect(dialog(frame)).toContainText('The folder is full')
  expect(await page.evaluate(() => window.unsaved)).toEqual([])
})
