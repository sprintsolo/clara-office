import { expect, test, type FrameLocator, type Locator, type Page } from '@playwright/test'
import { degrees, PDFDocument, rgb } from 'pdf-lib'
import { received } from './application'
import { sample } from './editor'
import { goTo, GUIDE, isReady, sheet, textOf, tool } from './pdf'
import { ask, openForAgent, refusal } from './pdf-agent'

type File = { name: string; bytes: Buffer; password?: string }
type Command = [name: string, input: object]
type Case = [name: string, file: () => Promise<File>, page: number, Command[], settings?: object]

const words = (page: number, changes: [old: string, text: string][]): Command[] =>
  changes.map(([old_text, new_text]) => ['edit_text', { page, old_text, new_text }])
const GUIDE_EDITS = words(2, [
  ['white', 'dark brown'],
  ['sack', 'one of the large paper sacks'],
  ['at six ', ''],
  ['water', '물'],
  ['물', '우유 milk'],
])
const CONTRACT_EDITS = words(1, [
  ['공급하는', '넘기는'],
  ['12,500,000', '9,800,000'],
  ['삼십 일', '육십오 영업일'],
])
const TURN: Command = ['apply_pdf_ops', { ops: [{ op: 'rotatePages', pages: [2], dir: 90 }] }]
const MOVE: Command = [
  'move_text_block',
  { page: 2, paragraph_text: 'Strong white', dx: 30, dy: 90 },
]
const MOVE_REWRITTEN: Command = [
  'move_text_block',
  { page: 2, paragraph_text: 'Any flour', dx: 30, dy: 90 },
]
const REWRITE: Command = [
  'edit_block',
  { page: 2, paragraph_text: 'Strong white', new_text: 'Any flour is good for a loaf.' },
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
  await tool(frame, 'Fit page')
  await goTo(frame, number)
  return frame
}
const give = async (page: Page, commands: Command[]) => {
  for (const [name, input] of commands) await ask(page, name, input)
}

interface Look {
  page: Buffer
  small: Buffer
}
const smallPicture = (frame: FrameLocator, number: number): Locator =>
  frame.locator('.pdf-thumb-box').nth(number - 1)
/** Chromium may take a white picture of what is larger than the window. */
async function lookOf(frame: FrameLocator, number: number): Promise<Look> {
  await expect(sheet(frame, number)).toBeInViewport({ ratio: 1 })
  return {
    page: await sheet(frame, number).screenshot({ animations: 'disabled' }),
    small: await smallPicture(frame, number).screenshot({ animations: 'disabled' }),
  }
}

const INK = 0.4
const TRACE_OF_INK = 0.1

/** PDFium and PDF.js smooth letters in their own ways. */
const shareOfInkMissingNearby = (page: Page, one: Buffer, other: Buffer) =>
  page.evaluate(
    async ([one, other, INK, TRACE_OF_INK]) => {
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
      const darkest = [...first.ink, ...second.ink].reduce((one, other) => Math.max(one, other))
      const alone = (of: typeof first, beside: typeof first) => {
        let [all, missed] = [0, 0]
        of.ink.forEach((ink, at) => {
          if (ink < INK * darkest) return
          all++
          const [x, y] = [at % of.width, Math.floor(at / of.width)]
          for (const down of [-2, -1, 0, 1, 2])
            for (const right of [-2, -1, 0, 1, 2])
              if (beside.ink[(y + down) * beside.width + x + right]! > TRACE_OF_INK * darkest)
                return
          missed++
        })
        return missed / all
      }
      return Math.max(alone(first, second), alone(second, first))
    },
    [one.toString('base64'), other.toString('base64'), INK, TRACE_OF_INK] as const,
  )
const SAME = 0.001
async function expectSameInk(page: Page, look: Look, wanted: Look) {
  expect(await shareOfInkMissingNearby(page, look.page, wanted.page)).toBeLessThan(SAME)
  expect(await shareOfInkMissingNearby(page, look.small, wanted.small)).toBeLessThan(SAME)
}
const looksLike = (page: Page, frame: FrameLocator, number: number, wanted: Look) =>
  expect(async () => expectSameInk(page, await lookOf(frame, number), wanted)).toPass({
    timeout: 15_000,
  })
async function lookWhenDrawn(page: Page, frame: FrameLocator, number: number): Promise<Look> {
  let [look, last] = [await lookOf(frame, number), null as Look | null]
  await expect(async () => {
    ;[look, last] = [await lookOf(frame, number), look]
    expect(look.page.equals(last.page) && look.small.equals(last.small)).toBe(true)
    await expectSameInk(page, look, last)
  }).toPass()
  return look
}

test.use({ viewport: { width: 1280, height: 1200 } })

const CASES: Case[] = [
  ['', async () => GUIDE, 2, GUIDE_EDITS],
  [
    ' on a page that is turned',
    () => guideWith((pdf) => pdf.getPage(1).setRotation(degrees(90))),
    2,
    GUIDE_EDITS,
  ],
  [' on a page that was just turned', async () => GUIDE, 2, [TURN, ...GUIDE_EDITS]],
  [' in a paragraph that it moved', async () => GUIDE, 2, [MOVE, REWRITE]],
  [' in a paragraph that it moved afterwards', async () => GUIDE, 2, [REWRITE, MOVE_REWRITTEN]],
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
for (const [where, file, number, commands, settings] of CASES)
  test(`words that an agent changed${where} look before the save as they do after it`, async ({
    page,
    baseURL,
  }) => {
    const given = await file()
    await openAt(page, baseURL!, given, number, settings)
    await give(page, commands)
    await ask(page, 'save_pdf')
    const { bytes } = (await received(page))[0]!
    const again = await openAt(page, baseURL!, { ...given, bytes }, number, settings)
    const saved = await lookWhenDrawn(page, again, number)

    const frame = await openAt(page, baseURL!, given, number, settings)
    const before = await lookWhenDrawn(page, frame, number)
    await give(page, commands)
    await looksLike(page, frame, number, saved)
    for (const _ of commands) await ask(page, 'undo_pdf')
    await looksLike(page, frame, number, before)
  })

test('an agent hears at once that a save keeps one of two changes in a piece of text', async ({
  page,
  baseURL,
}) => {
  await openAt(page, baseURL!, GUIDE, 2)
  await give(page, words(2, [['white', 'dark brown']]))
  const second = { page: 2, old_text: 'degrees', new_text: 'Celsius' }
  expect(await refusal(page, 'edit_text', second)).toContain('a save keeps only one of them')

  const new_text = 'Strong dark brown flour is the base of every loaf. Keep it below 20 Celsius.'
  await ask(page, 'edit_block', { page: 2, paragraph_text: 'Strong dark brown', new_text })
  await ask(page, 'save_pdf')
  const { bytes } = (await received(page))[0]!
  expect((await textOf(bytes, 2)).replace(/\s+/g, ' ')).toContain(new_text)
})

test('an agent hears at once which words a save cannot write', async ({ page, baseURL }) => {
  await openAt(page, baseURL!, GUIDE, 2)
  await give(page, words(2, [['white', 'dark brown']]))
  const smile = { page: 2, old_text: 'Flour', new_text: '\u{1F600}' }
  expect(await refusal(page, 'edit_text', smile)).toContain('characters no available font can draw')
})
