import { fileURLToPath } from 'node:url'
import { expect, type FrameLocator, type Locator, type Page } from '@playwright/test'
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
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { sample } from './editor'

export const GUIDE = { name: 'guide.pdf', bytes: sample('guide.pdf') }

/** The page itself, or the frame of an embedded editor. */
type Place = Page | FrameLocator
type Point = readonly [x: number, y: number]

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

/** Draws with a tool and puts it away. The points are parts of the window that shows the pages. */
export async function draw(page: Page, place: Place, name: string, ...points: [Point, ...Point[]]) {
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
export async function note(page: Page, place: Place, at: Point, words: string) {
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

/** Puts a picture on the page as a stamp. */
export async function stamp(page: Page, place: Place, at: Point) {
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

/** The objects of the file before that the file after no longer has as they were. */
export async function changedObjects(before: Uint8Array, after: Uint8Array) {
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
