import { expect, test, type FrameLocator, type Locator, type Page } from '@playwright/test'
import { degrees, PDFDocument, rgb } from 'pdf-lib'
import { received } from './application'
import { sample } from './editor'
import { goTo, GUIDE, isReady, sheet, textOf } from './pdf'
import { ask, openForAgent, refusal } from './pdf-agent'

type File = { name: string; bytes: Buffer; password?: string }
type Edit = [old: string, text: string]
type Case = [
  name: string,
  file: () => Promise<File>,
  page: number,
  edits: Edit[],
  settings?: object,
  turned?: boolean,
]

const GUIDE_EDITS: Edit[] = [
  ['white', 'dark brown'],
  ['sack', 'one of the large paper sacks'],
  ['at six ', ''],
  ['water', '물'],
  ['물', '우유 milk'],
]
const CONTRACT_EDITS: Edit[] = [
  ['공급하는', '넘기는'],
  ['12,500,000', '9,800,000'],
  ['삼십 일', '육십오 영업일'],
]

async function guideWith(change: (pdf: PDFDocument) => void): Promise<File> {
  const pdf = await PDFDocument.load(GUIDE.bytes)
  change(pdf)
  return { name: GUIDE.name, bytes: Buffer.from(await pdf.save({ useObjectStreams: false })) }
}
async function guideOnBlue(): Promise<File> {
  const source = await PDFDocument.load(GUIDE.bytes)
  const pdf = await PDFDocument.create()
  for (const embedded of await pdf.embedPdf(source, source.getPageIndices())) {
    const page = pdf.addPage([embedded.width, embedded.height])
    page.drawRectangle({ ...page.getSize(), color: rgb(0.7, 0.85, 1) })
    page.drawPage(embedded)
  }
  return { name: GUIDE.name, bytes: Buffer.from(await pdf.save({ useObjectStreams: false })) }
}

async function openAt(page: Page, baseURL: string, file: File, number: number, settings = {}) {
  const frame = await openForAgent(page, baseURL, file, settings)
  if (file.password) {
    await frame
      .getByRole('dialog', { name: 'This PDF is encrypted' })
      .locator('input')
      .fill(file.password)
    await page.keyboard.press('Enter')
  }
  await isReady(frame)
  await goTo(frame, number)
  return frame
}
const edit = async (page: Page, number: number, edits: Edit[]) => {
  for (const [old_text, new_text] of edits)
    await ask(page, 'edit_text', { page: number, old_text, new_text })
}

interface Look {
  page: Buffer
  small: Buffer
}
const smallPicture = (frame: FrameLocator, number: number): Locator =>
  frame.locator('.pdf-thumb-box').nth(number - 1)
const lookOf = async (frame: FrameLocator, number: number): Promise<Look> => ({
  page: await sheet(frame, number).screenshot({ animations: 'disabled' }),
  small: await smallPicture(frame, number).screenshot({ animations: 'disabled' }),
})

async function lookWhenStill(frame: FrameLocator, number: number): Promise<Look> {
  let [look, last] = [await lookOf(frame, number), null as Look | null]
  await expect(async () => {
    ;[look, last] = [await lookOf(frame, number), look]
    expect(look.page.equals(last.page) && look.small.equals(last.small)).toBe(true)
  }).toPass()
  return look
}

/** The share of the ink of each picture that has not even a trace of ink near it in the other one. PDFium and PDF.js smooth letters in their own ways. */
const difference = (page: Page, one: Buffer, other: Buffer) =>
  page.evaluate(
    async ([one, other]) => {
      const inkOf = async (png: string) => {
        const bytes = Uint8Array.from(atob(png), (letter) => letter.charCodeAt(0))
        const picture = await createImageBitmap(new Blob([bytes]))
        const { width, height } = picture
        const context = new OffscreenCanvas(width, height).getContext('2d')!
        context.drawImage(picture, 0, 0)
        const { data } = context.getImageData(0, 0, width, height)
        const light = (at: number) => data[4 * at]! + data[4 * at + 1]! + data[4 * at + 2]!
        const paper = light(Math.round(width * 0.05) + width * Math.round(height * 0.5))
        const ink = Array.from({ length: width * height }, (_, at) => Math.abs(light(at) - paper))
        return { width, ink }
      }
      const [first, second] = [await inkOf(one), await inkOf(other)]
      const alone = (of: typeof first, beside: typeof first) => {
        let [all, missed] = [0, 0]
        of.ink.forEach((ink, at) => {
          if (ink < 200) return
          all++
          const [x, y] = [at % of.width, Math.floor(at / of.width)]
          for (const down of [-1, 0, 1])
            for (const right of [-1, 0, 1])
              if (beside.ink[(y + down) * beside.width + x + right]! > 60) return
          missed++
        })
        return missed / all
      }
      return Math.max(alone(first, second), alone(second, first))
    },
    [one.toString('base64'), other.toString('base64')] as const,
  )
const SAME = 0.002
const looksLike = (page: Page, frame: FrameLocator, number: number, wanted: Look) =>
  expect(async () => {
    const look = await lookOf(frame, number)
    expect(await difference(page, look.page, wanted.page)).toBeLessThan(SAME)
    expect(await difference(page, look.small, wanted.small)).toBeLessThan(SAME)
  }).toPass({ timeout: 15_000 })

test.use({ viewport: { width: 1280, height: 1200 } })

const CASES: Case[] = [
  ['', async () => GUIDE, 2, GUIDE_EDITS],
  [
    ' on a page that is turned',
    () => guideWith((pdf) => pdf.getPage(1).setRotation(degrees(90))),
    2,
    GUIDE_EDITS,
  ],
  [' on a page that was just turned', async () => GUIDE, 2, GUIDE_EDITS, {}, true],
  [' on a colored ground', guideOnBlue, 2, GUIDE_EDITS],
  [' at night', async () => GUIDE, 2, GUIDE_EDITS, { theme: 'dark' }],
  [
    ' in Korean',
    async () => ({ name: 'contract.pdf', bytes: sample('contract.pdf') }),
    1,
    CONTRACT_EDITS,
  ],
  [
    ' in a locked PDF',
    async () => ({
      name: 'contract-locked.pdf',
      bytes: sample('contract-locked.pdf'),
      password: 'owner',
    }),
    1,
    CONTRACT_EDITS,
  ],
]
for (const [where, file, number, edits, settings, turned] of CASES)
  test(`words that an agent changed${where} look before the save as they do after it`, async ({
    page,
    baseURL,
  }) => {
    const given = await file()
    const turn = async () => {
      const ops = [{ op: 'rotatePages', pages: [number], dir: 90 }]
      if (turned) await ask(page, 'apply_pdf_ops', { ops })
    }
    await openAt(page, baseURL!, given, number, settings)
    await turn()
    await edit(page, number, edits)
    await ask(page, 'save_pdf')
    const { bytes } = (await received(page))[0]!
    const again = await openAt(page, baseURL!, { ...given, bytes }, number, settings)
    const saved = await lookWhenStill(again, number)

    const frame = await openAt(page, baseURL!, given, number, settings)
    await turn()
    const before = await lookWhenStill(frame, number)
    await edit(page, number, edits)
    await looksLike(page, frame, number, saved)
    for (const _ of edits) await ask(page, 'undo_pdf')
    await looksLike(page, frame, number, before)
  })

test('an agent hears at once that a save keeps one of two changes in a piece of text', async ({
  page,
  baseURL,
}) => {
  await openAt(page, baseURL!, GUIDE, 2)
  await edit(page, 2, [['white', 'dark brown']])
  const second = { page: 2, old_text: 'degrees', new_text: 'Celsius' }
  expect(await refusal(page, 'edit_text', second)).toContain('a save keeps only one of them')

  const new_text = 'Strong dark brown flour is the base of every loaf. Keep it below 20 Celsius.'
  await ask(page, 'edit_block', { page: 2, paragraph_text: 'Strong dark brown', new_text })
  await ask(page, 'save_pdf')
  const { bytes } = (await received(page))[0]!
  expect((await textOf(bytes, 2)).replace(/\s+/g, ' ')).toContain(new_text)
})
