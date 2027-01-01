import { fileURLToPath } from 'node:url'
import { deflateSync } from 'node:zlib'
import { expect, type Frame, type FrameLocator, type Locator, type Page } from '@playwright/test'
import {
  PDFArray,
  PDFCheckBox,
  PDFDict,
  PDFDocument,
  PDFDropdown,
  PDFHexString,
  PDFName,
  PDFRawStream,
  PDFString,
  PDFTextField,
  type PDFObject,
} from 'pdf-lib'
import { getDocument, OPS, Util } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { PASSWORD } from '../certificates'
import { collectDownloads, sample } from './editor'

export const GUIDE = { name: 'guide.pdf', bytes: sample('guide.pdf') }

type Place = Page | FrameLocator
type ShareOfView = readonly [x: number, y: number]

export const sheet = (place: Place, number = 1) =>
  place.locator(`.pdf-page`, { has: place.locator('.pdf-page-content') }).nth(number - 1)
export const isReady = (place: Place) =>
  expect(place.locator('.pdf-page-content canvas').first()).toBeVisible({ timeout: 30_000 })

/** A click on the tab that is open closes the ribbon. */
export async function tab(place: Place, name: string) {
  const wanted = place.locator('.ribbon-tab', { hasText: new RegExp(`^${name}$`) })
  if (!/\bactive\b/.test((await wanted.getAttribute('class'))!)) await wanted.click()
}
export const tool = (place: Place, name: string) =>
  place
    .locator('button.rb-big', { hasText: new RegExp(`^${name}$`) })
    .first()
    .click()
export async function goTo(place: Place, number: number) {
  await place
    .locator('.pdf-thumb')
    .nth(number - 1)
    .click()
  await expect(place.locator('.pdf-thumb').nth(number - 1)).toHaveClass(/pdf-thumb-active/)
}

const middleOf = async (locator: Locator) => {
  const { x, y, width, height } = (await locator.boundingBox())!
  return { left: x + 2, right: x + width - 2, y: y + height / 2 }
}
export async function select(page: Page, place: Place, words: string) {
  const line = place.locator('.textLayer span', { hasText: words }).first()
  await line.scrollIntoViewIfNeeded()
  const { left, right, y } = await middleOf(line)
  await page.mouse.move(left, y)
  await page.mouse.down()
  await page.mouse.move(right, y, { steps: 5 })
  await page.mouse.up()
  await expect(place.locator('.pdf-sel-popup')).toBeVisible()
}
export async function highlight(page: Page, place: Place, words: string) {
  await select(page, place, words)
  await place.locator('.pdf-sel-popup button').first().click()
}

export async function draw(
  page: Page,
  place: Place,
  name: string,
  ...points: [ShareOfView, ...ShareOfView[]]
) {
  await tab(place, 'Annotate')
  await tool(place, name)
  const { x, y, width, height } = (await place.locator('.pdf-scroll').boundingBox())!
  const [first, ...rest] = points.map(([right, down]) => [x + right * width, y + down * height])
  await page.mouse.move(first![0]!, first![1]!)
  await page.mouse.down()
  for (const [right, down] of rest) await page.mouse.move(right!, down!, { steps: 5 })
  await page.mouse.up()
  await tool(place, name)
}
export async function note(page: Page, place: Place, at: ShareOfView, words: string) {
  await draw(page, place, 'Note', at)
  await place.locator('.pdf-note-draft-box textarea').fill(words)
  await page.keyboard.press('ControlOrMeta+Enter')
  await expect(place.locator('.pdf-note-comment-body', { hasText: words })).toBeVisible()
  await place.locator('.pdf-note-card-close').click()
}

export async function fillForm(page: Page, place: Place, name: string) {
  await goTo(place, 4)
  await place.getByTitle('name', { exact: true }).fill(name)
  await place.getByRole('button', { name: 'bread' }).click()
  await place.getByRole('option', { name: 'Rye bread' }).click()
  await place.locator('.pdf-form-checkbox').click()
}

export async function stamp(page: Page, place: Place, at: ShareOfView) {
  await tab(place, 'Annotate')
  await tool(place, 'Stamp')
  const dialog = place.getByRole('dialog')
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    dialog.locator('.sign-image').click(),
  ])
  await chooser.setFiles(fileURLToPath(new URL('../samples/stamp.png', import.meta.url)))
  await dialog.locator('.btn-primary').click()
  const { x, y, width, height } = (await place.locator('.pdf-scroll').boundingBox())!
  await page.mouse.click(x + at[0] * width, y + at[1] * height)
}

export async function correct(page: Page, place: Place, line: string, words: string) {
  await tab(place, 'Edit')
  await tool(place, 'Edit text')
  const { left, y } = await middleOf(place.locator('.textLayer span', { hasText: line }).first())
  await page.mouse.click(left + 5, y)
  await place.locator('.pdf-textedit-input').fill(words)
}

export async function textOf(bytes: Uint8Array, number: number) {
  const loading = getDocument({ data: new Uint8Array(bytes), verbosity: 0 })
  const pdf = await loading.promise
  const { items } = await (await pdf.getPage(number)).getTextContent()
  await loading.destroy()
  return items.map((item) => ('str' in item ? item.str : '')).join(' ')
}

export function saver(page: Page) {
  const downloads = collectDownloads(page)
  return async (ask = () => page.keyboard.press('ControlOrMeta+s')) => {
    const before = downloads.length
    await ask()
    await expect.poll(() => downloads.length).toBe(before + 1)
    await expect(page.getByText('Saving…')).toHaveCount(0)
    return downloads.at(-1)!.bytes
  }
}

export async function picturesOn(bytes: Uint8Array, number: number, password?: string) {
  const loading = getDocument({ data: new Uint8Array(bytes), password, verbosity: 0 })
  const page = await (await loading.promise).getPage(number)
  const { fnArray, argsArray } = await page.getOperatorList()
  await loading.destroy()
  const pictures: { x: number; y: number; width: number; height: number }[] = []
  const saved: number[][] = []
  let matrix = [1, 0, 0, 1, 0, 0]
  for (const [index, operator] of fnArray.entries()) {
    if (operator === OPS.save) saved.push(matrix)
    else if (operator === OPS.restore) matrix = saved.pop()!
    else if (operator === OPS.transform) matrix = Util.transform(matrix, argsArray[index])
    else if (operator === OPS.paintImageXObject) {
      const [a, b, c, d, x, y] = matrix as [number, number, number, number, number, number]
      pictures.push({ x, y, width: Math.hypot(a, b), height: Math.hypot(c, d) })
    }
  }
  return pictures
}

export async function withRoomToShrink(file: Uint8Array) {
  const document = await PDFDocument.load(file)
  const contents = deflateSync('words that repeat '.repeat(20_000), { level: 0 })
  const stream = document.context.stream(contents, { Filter: 'FlateDecode' })
  document.catalog.set(PDFName.of('Notes'), document.context.register(stream))
  return document
}

declare global {
  interface Window {
    drawnLetters: { text: string; isOfClara: boolean }[]
  }
}
export const watchDrawnLetters = (page: Page) =>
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
export const drawnLetters = (page: Page | Frame) => page.evaluate(() => window.drawnLetters)
export const KOREAN_FONT = /ClaraSansKR-Regular[^/]*\.gz$/

const text = (value: PDFObject | undefined) =>
  value instanceof PDFString || value instanceof PDFHexString ? value.decodeText() : undefined

export async function annotationsIn(bytes: Uint8Array) {
  const pdf = await PDFDocument.load(bytes, { updateMetadata: false })
  return pdf.getPages().flatMap(({ node }, index) => {
    const list = node.Annots()
    return (list?.asArray() ?? []).map((entry) => {
      const annotation = pdf.context.lookup(entry, PDFDict)
      const read = (key: string) => annotation.lookup(PDFName.of(key))
      return {
        page: index + 1,
        type: String(read('Subtype')).slice(1),
        contents: text(read('Contents')),
        author: text(read('T')),
        answers: read('IRT') !== undefined,
      }
    })
  })
}
export const commentsIn = async (bytes: Uint8Array) =>
  (await annotationsIn(bytes)).filter(({ type }) => !/^(Link|Widget|Popup)$/.test(type))

export async function valuesIn(bytes: Uint8Array) {
  const form = (await PDFDocument.load(bytes, { updateMetadata: false })).getForm()
  return Object.fromEntries(
    form.getFields().map((field) => {
      if (field instanceof PDFTextField) return [field.getName(), field.getText()]
      if (field instanceof PDFDropdown) return [field.getName(), field.getSelected()[0]]
      if (field instanceof PDFCheckBox) return [field.getName(), field.isChecked()]
      throw new Error(`${field.getName()} is of a kind the tests do not read`)
    }),
  )
}

export async function kindsOfChangedObjects(before: Uint8Array, after: Uint8Array) {
  const [old, now] = await Promise.all(
    [before, after].map((bytes) => PDFDocument.load(bytes, { updateMetadata: false })),
  )
  const written = (object: PDFObject | undefined) =>
    object instanceof PDFRawStream
      ? `${object.dict} ${Buffer.from(object.contents).toString('base64')}`
      : String(object)
  const kind = (object: PDFObject) => {
    if (object instanceof PDFArray) return 'Array'
    const dict = object instanceof PDFRawStream ? object.dict : object
    if (!(dict instanceof PDFDict)) return String(object)
    const name = dict.get(PDFName.of('Subtype')) ?? dict.get(PDFName.of('Type'))
    return name ? String(name).slice(1) : `with ${dict.keys().join(' ')}`
  }
  return old!.context
    .enumerateIndirectObjects()
    .filter(([ref, object]) => written(object) !== written(now!.context.lookup(ref)))
    .map(([, object]) => kind(object))
}

export const signing = (place: Place) => place.locator('.pdf-cert-dialog')
export async function startSigning(place: Place) {
  await tab(place, 'Annotate')
  await tool(place, 'Certificate sign')
  await expect(signing(place)).toBeVisible()
}
export async function chooseCertificate(page: Page, place: Place, name: string, buffer: Buffer) {
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    signing(place)
      .getByRole('button', { name: /Choose certificate/ })
      .click(),
  ])
  await chooser.setFiles({ name, mimeType: 'application/x-pkcs12', buffer })
}
export async function checkCertificate(place: Place, password = PASSWORD) {
  await signing(place).locator('input[type=password]').fill(password)
  await signing(place).getByRole('button', { name: 'Check certificate' }).click()
}
export async function signAs(place: Place, name: string) {
  await signing(place)
    .getByRole('button', { name: /Sign and save/ })
    .click()
  const question = place.locator('.co-dialog')
  await question.locator('input').fill(name)
  await question.getByRole('button', { name: 'Save', exact: true }).click()
}
