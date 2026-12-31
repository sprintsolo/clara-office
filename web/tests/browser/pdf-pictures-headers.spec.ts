import { fileURLToPath } from 'node:url'
import {
  expect,
  test,
  type BrowserContext,
  type FrameLocator,
  type Locator,
  type Page,
} from '@playwright/test'
import { PDFDict, PDFDocument, PDFHexString, PDFName } from 'pdf-lib'
import { embed, outcome, received, visit } from './application'
import { everythingHeld, NOTHING } from './browser-storage'
import { collectDownloads, open } from './editor'
import {
  goTo,
  GUIDE,
  isReady,
  kindsOfChangedObjects,
  picturesOn,
  saver,
  sheet,
  tab,
  textOf,
  tool,
} from './pdf'

type Place = Page | FrameLocator
type ShareOfPage = readonly [x: number, y: number]
const PICTURE = fileURLToPath(new URL('../samples/stamp.png', import.meta.url))

async function openGuide(page: Page) {
  const problems = await open(page, 'pdf', GUIDE.name, GUIDE.bytes, '', 'en')
  await isReady(page)
  await tab(page, 'View')
  await page.locator('.ribbon button', { hasText: /^Fit page$/ }).click()
  return problems
}
const at = async (place: Place, number: number, [right, down]: ShareOfPage) => {
  const { x, y, width, height } = (await sheet(place, number).boundingBox())!
  return [x + right * width, y + down * height] as const
}
const click = async (page: Page, place: Place, number: number, share: ShareOfPage) =>
  page.mouse.click(...(await at(place, number, share)))
async function drag(page: Page, place: Place, number: number, from: ShareOfPage, to: ShareOfPage) {
  await page.mouse.move(...(await at(place, number, from)))
  await page.mouse.down()
  await page.mouse.move(...(await at(place, number, to)), { steps: 5 })
  await page.mouse.up()
}
const dialog = (place: Place) => place.locator('.modal[role=dialog]')
const confirm = (place: Place) => dialog(place).locator('.modal-actions .btn-primary').click()
const field = (place: Place, name: string) =>
  dialog(place)
    .locator('.dlg-field', { hasText: new RegExp(`^${name}`) })
    .locator('input, textarea')
    .first()
async function choose(page: Page, button: Locator, file: Parameters<Page['setInputFiles']>[1]) {
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), button.click()])
  await chooser.setFiles(file)
}
const undo = (page: Page) => page.keyboard.press('ControlOrMeta+z')

test('a picture is put in, moved, made transparent and deleted, and the rest of the file stays', async ({
  page,
}) => {
  const save = saver(page)
  const problems = await openGuide(page)
  await goTo(page, 2)
  await tab(page, 'Edit')
  await choose(page, page.locator('button.rb-big', { hasText: /^Insert image$/ }), PICTURE)
  await click(page, page, 2, [0.4, 0.6])
  await expect(sheet(page, 2).locator('.pdf-imgedit-img')).toHaveCount(1)
  const added = await save()
  const [picture, ...others] = await picturesOn(added, 2)
  expect(others).toEqual([])
  expect(await kindsOfChangedObjects(GUIDE.bytes, added)).toEqual(['Page'])
  for (const number of [1, 2, 3, 4, 5])
    expect(await textOf(added, number)).toBe(await textOf(GUIDE.bytes, number))

  const onPage = page.locator('.pdf-imgedit-hit')
  await tool(page, 'Edit images')
  await expect(onPage).toHaveCount(1)
  await drag(page, page, 2, [0.4, 0.6], [0.6, 0.7])
  await click(page, page, 2, [0.6, 0.7])
  await page.locator('.pdf-del-popup').getByRole('button', { name: 'Transparency' }).click()
  await page.locator('.pdf-opacity-menu button', { hasText: '50%' }).click()
  await expect(page.locator('.pdf-opacity-menu')).toHaveCount(0)
  const changed = await save()
  const [moved, ...rest] = await picturesOn(changed, 2)
  expect(rest).toEqual([])
  expect(moved!.x - picture!.x).toBeCloseTo(0.2 * 595.28, -1)
  expect(picture!.y - moved!.y).toBeCloseTo(0.1 * 841.89, -1)
  expect([moved!.width, moved!.height]).toEqual([
    expect.closeTo(picture!.width, 0),
    expect.closeTo(picture!.height, 0),
  ])

  await expect(onPage).toHaveCount(1)
  await click(page, page, 2, [0.6, 0.7])
  await page.keyboard.press('Delete')
  const deleted = await save()
  expect(await picturesOn(deleted, 2)).toEqual([])
  expect(await textOf(deleted, 2)).toBe(await textOf(GUIDE.bytes, 2))
  expect(problems).toEqual([])
})

declare global {
  interface Window {
    drawnLetters: { text: string; isOfClara: boolean }[]
  }
}
const watchDrawnLetters = (page: Page) =>
  page.addInitScript(() => {
    window.drawnLetters = []
    const { fillText } = CanvasRenderingContext2D.prototype
    const pixels = (font: string, text: string) => {
      const context = new OffscreenCanvas(400, 100).getContext('2d')!
      context.font = font
      context.fillText(text, 10, 70)
      return context.getImageData(0, 0, 400, 100).data.join()
    }
    CanvasRenderingContext2D.prototype.fillText = function (text, ...place) {
      if (/[가-힣]/.test(text)) {
        const start = this.font.replace(/([\d.]+px).*/, '40px')
        const isHere = [...document.fonts].some(
          ({ family, status }) => /Clara Sans KR/.test(family) && status === 'loaded',
        )
        const letters = text.replace(/[^가-힣]/g, '').slice(0, 8)
        const used = pixels(this.font.replace(/[\d.]+px/, '40px'), letters)
        const isOfClara = isHere && used === pixels(`${start} "Clara Sans KR"`, letters)
        window.drawnLetters.push({ text, isOfClara })
      }
      return fillText.call(this, text, ...place)
    }
  })
const drawnLetters = (page: Page) => page.evaluate(() => window.drawnLetters)
const KOREAN_FONT = /ClaraSansKR-Regular[^/]*\.gz$/

async function writeHeader(place: Place, left: string) {
  await tab(place, 'Edit')
  await tool(place, 'Watermark')
  await dialog(place).locator('.dlg-tabs button', { hasText: 'Header' }).click()
  await field(place, 'Header L').fill(left)
}

test('headers and Bates numbers are written in Korean on every page, and can be taken back', async ({
  page,
}) => {
  await watchDrawnLetters(page)
  const save = saver(page)
  const problems = await openGuide(page)
  const asked: string[] = []
  page.on(
    'request',
    (request) => void (KOREAN_FONT.test(request.url()) && asked.push(request.url())),
  )
  await writeHeader(page, '한빛상사')
  await field(page, 'Footer R').fill('{page} / {total} 쪽')
  await confirm(page)
  await expect(dialog(page)).toHaveCount(0)
  expect(asked).toHaveLength(1)
  const drawn = sheet(page).locator('.pdf-stamp-preview')
  await expect(drawn).toHaveCount(2)
  await undo(page)
  await expect(drawn).toHaveCount(0)
  await page.keyboard.press('ControlOrMeta+Shift+z')
  await expect(drawn).toHaveCount(2)

  await tab(page, 'Pages')
  await tool(page, 'Bates')
  await field(page, 'Prefix').fill('한빛-')
  await field(page, 'First page').fill('2')
  await confirm(page)
  await expect(dialog(page)).toHaveCount(0)
  const saved = await save()
  for (const number of [1, 2, 3, 4, 5]) {
    expect(await picturesOn(saved, number)).toHaveLength(2)
    const words = await textOf(saved, number)
    expect(words).toContain(await textOf(GUIDE.bytes, number))
    expect(/한빛-\d+/.test(words)).toBe(number > 1)
  }
  const letters = await drawnLetters(page)
  expect(letters.map(({ text }) => text)).toEqual(expect.arrayContaining(['한빛상사', '5 / 5 쪽']))
  expect(letters.filter(({ isOfClara }) => !isOfClara)).toEqual([])
  expect(problems).toEqual([])
})

test('nothing is drawn without the Korean letters, and the next try gets them', async ({
  page,
}) => {
  await watchDrawnLetters(page)
  await openGuide(page)
  await page.route(KOREAN_FONT, (route) => route.abort())
  await writeHeader(page, '한빛상사')
  await confirm(page)
  const message = page.locator('.co-dialog')
  await expect(message).toContainText('The Korean letters could not be downloaded')
  await page.keyboard.press('Escape')
  await expect(message).toHaveCount(0)
  await expect(field(page, 'Header L')).toHaveValue('한빛상사')

  await page.unroute(KOREAN_FONT)
  await confirm(page)
  await expect(sheet(page).locator('.pdf-stamp-preview')).toHaveCount(2)
  const letters = await drawnLetters(page)
  expect(letters.length).toBeGreaterThan(0)
  expect(letters.filter(({ isOfClara }) => !isOfClara)).toEqual([])
})

for (const [what, text] of [
  ['Chinese characters', '韓國'],
  ['signs of Korean documents', '※ ₩1,000'],
] as const)
  test(`${what} get the same letters`, async ({ page }) => {
    await openGuide(page)
    const letters = page.waitForResponse(KOREAN_FONT)
    await writeHeader(page, text)
    expect((await letters).ok()).toBe(true)
    await confirm(page)
    await expect(sheet(page).locator('.pdf-stamp-preview')).toHaveCount(2)
    const isThere = (text: string) => document.fonts.check('12px "Clara Sans KR"', text)
    expect(await page.evaluate(isThere, text)).toBe(true)
  })

async function openInTab(context: BrowserContext) {
  const page = await context.newPage()
  await openGuide(page)
  return page
}
async function openSign(place: Place) {
  await tab(place, 'Annotate')
  await tool(place, 'Sign')
  await expect(dialog(place)).toBeVisible()
}
async function signTyped(page: Page, place: Place, name: string) {
  await openSign(place)
  await dialog(place).locator('.dlg-tabs button', { hasText: 'Type' }).click()
  await dialog(place).locator('input.dlg-input').fill(name)
  await confirm(place)
  await expect(dialog(place)).toHaveCount(0)
  await page.keyboard.press('Escape')
}

test('a person who starts to draw while the letters are on their way goes on drawing', async ({
  page,
}) => {
  await openGuide(page)
  let letGo = () => {}
  const held = new Promise<void>((resolve) => (letGo = resolve))
  await page.route(KOREAN_FONT, async (route) => {
    await held
    await route.continue()
  })
  await openSign(page)
  const tabs = dialog(page).locator('.dlg-tabs button')
  await tabs.filter({ hasText: 'Type' }).click()
  await dialog(page).locator('input.dlg-input').fill('홍길동')
  await confirm(page)
  await tabs.filter({ hasText: 'Draw' }).click()
  const canvas = (await dialog(page).locator('canvas').boundingBox())!
  await page.mouse.move(canvas.x + 40, canvas.y + 40)
  await page.mouse.down()
  await page.mouse.move(canvas.x + 90, canvas.y + 60, { steps: 4 })
  await page.mouse.up()
  letGo()
  await page.waitForFunction(() =>
    [...document.fonts].some(({ family }) => /Clara Sans KR/.test(family)),
  )
  await expect(dialog(page).locator('canvas')).toBeVisible()
  await confirm(page)
  await expect(dialog(page)).toHaveCount(0)
})

const keptSignatures = (place: Place) => dialog(place).locator('.sign-saved-item')
const SIGNATURES = 'pdf-signatures.json'
const IN_BROWSER = `clara-office ▸ files ▸ ${SIGNATURES}`

test('a signature is there after the tab was closed, and a person can remove it', async ({
  context,
}) => {
  const first = await openInTab(context)
  await signTyped(first, first, '홍길동')
  await expect
    .poll(async () => Object.keys((await everythingHeld(first)).databases))
    .toEqual([IN_BROWSER])
  await first.close({ runBeforeUnload: false })

  const second = await openInTab(context)
  const other = await openInTab(context)
  await signTyped(other, other, 'Hong')
  await openSign(second)
  await expect(keptSignatures(second)).toHaveCount(2)
  await keptSignatures(second).first().locator('img').click()
  await expect(dialog(second)).toHaveCount(0)
  await click(second, second, 1, [0.5, 0.5])
  await expect(sheet(second).locator('svg image')).toHaveCount(1)

  await openSign(second)
  await keptSignatures(second).first().hover()
  await keptSignatures(second).first().getByRole('button').last().click()
  await expect(keptSignatures(second)).toHaveCount(1)
  await second.keyboard.press('Escape')
  await openSign(other)
  await expect(keptSignatures(other)).toHaveCount(1)
  await other.keyboard.press('Escape')

  await other.getByRole('button', { name: 'Menu', exact: true }).click()
  await other.getByRole('menuitem', { name: 'Help', exact: true }).click()
  await other.getByRole('menuitem', { name: 'Forget My Settings…', exact: true }).click()
  await other.locator('.co-dialog').getByRole('button', { name: 'Forget', exact: true }).click()
  await expect.poll(() => everythingHeld(other)).toEqual(NOTHING)
  await openSign(second)
  await expect(keptSignatures(second)).toHaveCount(0)
})

test('a new signature does not take the place of kept ones that could not be read', async ({
  context,
}) => {
  const page = await openInTab(context)
  await signTyped(page, page, 'Hong')
  await openSign(page)
  await expect(keptSignatures(page)).toHaveCount(1)
  await page.keyboard.press('Escape')
  const before = (await everythingHeld(page)).databases
  await page.evaluate(() => {
    const { getAll } = IDBObjectStore.prototype
    Object.assign(window, { readAgain: () => (IDBObjectStore.prototype.getAll = getAll) })
    IDBObjectStore.prototype.getAll = () => {
      throw new DOMException('not now', 'UnknownError')
    }
  })
  await openSign(page)
  await dialog(page).locator('.dlg-tabs button', { hasText: 'Type' }).click()
  await dialog(page).locator('input.dlg-input').fill('Kim')
  await confirm(page)
  await expect(page.locator('.co-dialog')).toContainText('not now')
  await page.evaluate(() => (window as unknown as { readAgain: () => void }).readAgain())
  expect((await everythingHeld(page)).databases).toEqual(before)
})

test('a browser that keeps nothing still signs, and says that the signature is not kept', async ({
  page,
}) => {
  await page.addInitScript(() => {
    IDBFactory.prototype.open = () => {
      throw new DOMException('denied', 'SecurityError')
    }
  })
  await openGuide(page)
  await openSign(page)
  await dialog(page).locator('.dlg-tabs button', { hasText: 'Type' }).click()
  await dialog(page).locator('input.dlg-input').fill('Hong')
  await confirm(page)
  const message = page.locator('.co-dialog')
  await expect(message).toContainText('The signature was not kept for the next time')
  await message.getByRole('button', { name: 'OK' }).click()
  await click(page, page, 1, [0.5, 0.5])
  await expect(sheet(page).locator('svg image')).toHaveCount(1)
})

test('an application that keeps what a person sets up receives the signatures', async ({
  page,
  baseURL,
}) => {
  await visit(page)
  await page.evaluate(() => {
    const embedEditor = window.embedEditor
    const kept: Record<string, unknown> = {}
    Object.assign(window, { kept })
    const onChange = async (name: string, value: unknown) => void (kept[name] = value)
    window.embedEditor = (container, options) =>
      embedEditor(container, { ...options, personal: { items: {}, onChange } })
  })
  const frame = await embed(page, baseURL!, 'pdf', GUIDE)
  expect(await outcome(page)).toBe('opened')
  await isReady(frame)
  await signTyped(page, frame, 'Hong')
  const kept = () =>
    page.evaluate((name) => {
      const bytes = (window as unknown as { kept: Record<string, Uint8Array> }).kept[name]
      return bytes && new TextDecoder().decode(bytes)
    }, SIGNATURES)
  await expect.poll(kept).toContain('"kind":"image"')
  await openSign(frame)
  await expect(keptSignatures(frame)).toHaveCount(1)
})

async function bookmarksIn(bytes: Uint8Array) {
  const pdf = await PDFDocument.load(bytes, { updateMetadata: false })
  const pages = pdf.getPages().map(({ ref }) => String(ref))
  const found: [title: string, page: number][] = []
  const outlines = pdf.catalog.lookup(PDFName.of('Outlines'), PDFDict)
  let item = outlines.lookupMaybe(PDFName.of('First'), PDFDict)
  while (item) {
    const title = item.lookup(PDFName.of('Title')) as PDFHexString
    const target = String(item.lookup(PDFName.of('Dest'))).match(/\d+ \d+ R/)![0]
    found.push([title.decodeText(), pages.indexOf(target) + 1])
    item = item.lookupMaybe(PDFName.of('Next'), PDFDict)
  }
  return found
}

test('bookmarks lead to their page after the pages were turned round', async ({ page }) => {
  const save = saver(page)
  const problems = await openGuide(page)
  await tab(page, 'Pages')
  await tool(page, 'Reverse order')
  await tab(page, 'View')
  await tool(page, 'Outline')
  const header = page.locator('.pdf-outline-header')
  await header.getByRole('button', { name: 'Edit bookmarks' }).click()
  const row = (title: string) => page.locator('.pdf-bookmark-row', { hasText: title })
  await row('The morning plan').hover()
  await row('The morning plan').getByRole('button', { name: 'Rename bookmark' }).click()
  await page.locator('.pdf-bookmark-row input').fill('아침 계획')
  await page.keyboard.press('Enter')
  await row('Suppliers').hover()
  await row('Suppliers').getByRole('button', { name: 'Delete bookmark' }).click()
  await row('Order form').locator('.pdf-bookmark-title').click()
  await page.locator('.pdf-bookmark-add').click()
  const added = page.locator('.pdf-bookmark-row').last()
  await added.hover()
  await added.getByRole('button', { name: 'Rename bookmark' }).click()
  await page.locator('.pdf-bookmark-row input').fill('별지')
  await page.keyboard.press('Enter')
  const saved = await save()
  expect(await bookmarksIn(saved)).toEqual([
    ['Welcome', 5],
    ['Flour and starters', 4],
    ['아침 계획', 3],
    ['Order form', 2],
    ['별지', 2],
  ])
  expect(problems).toEqual([])
})

test('an attached file goes to the application, and the properties to other programs', async ({
  page,
  baseURL,
}) => {
  const problems = await visit(page)
  const downloads = collectDownloads(page)
  const frame = await embed(page, baseURL!, 'pdf', GUIDE)
  expect(await outcome(page)).toBe('opened')
  await isReady(frame)
  await tool(frame, 'Properties')
  await field(frame, 'Title').fill('제빵 안내서')
  await confirm(frame)
  await tab(frame, 'View')
  await tool(frame, 'Attachments')
  const quote = { name: '견적서.txt', mimeType: 'text/plain', buffer: Buffer.from('밀가루 10') }
  await choose(page, frame.locator('.pdf-attachments-add'), quote)
  const attached = frame.locator('.pdf-attachment')
  await expect(attached).toContainText('견적서.txt')
  await page.keyboard.press('ControlOrMeta+s')
  await expect.poll(async () => (await received(page)).length).toBe(1)
  const [saved] = await received(page)
  const pdf = await PDFDocument.load(saved!.bytes, { updateMetadata: false })
  expect([pdf.getTitle(), pdf.getAuthor()]).toEqual(['제빵 안내서', 'Dana Reed'])

  await attached.getByRole('button', { name: 'Export' }).click()
  await frame.locator('.co-dialog').getByRole('button', { name: 'Save', exact: true }).click()
  await expect.poll(async () => (await received(page)).length).toBe(2)
  expect((await received(page)).at(-1)).toEqual({
    kind: 'export',
    name: '견적서.txt',
    bytes: quote.buffer,
  })
  expect(downloads).toEqual([])
  await attached.getByRole('button', { name: 'Remove' }).click()
  await expect(attached).toHaveClass(/removing/)
  await page.keyboard.press('ControlOrMeta+s')
  await expect.poll(async () => (await received(page)).length).toBe(3)
  const without = (await received(page)).at(-1)!.bytes
  expect([saved!.bytes, without].map((bytes) => bytes.includes(quote.buffer))).toEqual([
    true,
    false,
  ])
  expect(await textOf(without, 2)).toBe(await textOf(GUIDE.bytes, 2))
  expect(problems).toEqual([])
})
