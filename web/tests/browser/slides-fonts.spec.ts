import { expect, test, type Page } from '@playwright/test'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { desktopLayout } from './desktop-layout'
import { contents, open, sample } from './editor'

interface RenderText {
  lines: { runs: { text: string }[] }[]
}
interface RenderNode {
  sourceId: string
  text?: RenderText
  cells?: { text: RenderText }[]
}
interface SlidesApi {
  getRenderSlides(): Promise<{ widthPx: number; nodes: RenderNode[] }[]>
  editText(change: object): Promise<unknown>
  editTableCell(change: object): Promise<unknown>
  save(): Promise<unknown>
}

const openKorean = async (page: Page) => {
  const problems = await open(page, 'slides', 'korean.pptx')
  await expect(page.locator('.thumb')).toHaveCount(7, { timeout: 30_000 })
  return problems
}

/** The lines of every box and cell, as the page draws them. */
const linesOnPage = (page: Page) =>
  page.evaluate(async () => {
    const { slidesApi } = window as unknown as { slidesApi: SlidesApi }
    const linesOf = ({ lines }: RenderText) =>
      lines.map(({ runs }) => runs.map((run) => run.text).join(''))
    return (await slidesApi.getRenderSlides()).map(({ nodes }) =>
      nodes.flatMap(({ text, cells }) =>
        text ? [linesOf(text)] : cells!.map((cell) => linesOf(cell.text)),
      ),
    )
  })

/** Adds a letter to the end of every box and cell, the way the editor does when typing ends. */
const addLetterEverywhere = (page: Page, letter: string) =>
  page.evaluate(async (added) => {
    const { slidesApi } = window as unknown as { slidesApi: SlidesApi }
    const withLetter = ({ lines }: RenderText) => {
      const text = lines.map(({ runs }) => runs.map((run) => run.text).join('')).join('')
      return [{ srcPara: 0, runs: [{ text: text + added, srcPara: 0, srcRun: 0 }] }]
    }
    for (const [slideIndex, { nodes }] of (await slidesApi.getRenderSlides()).entries())
      for (const { sourceId, text, cells } of nodes)
        if (text) await slidesApi.editText({ slideIndex, sourceId, paragraphs: withLetter(text) })
        else
          for (const [col, cell] of cells!.entries())
            await slidesApi.editTableCell({
              slideIndex,
              sourceId,
              row: 0,
              col,
              paragraphs: withLetter(cell.text),
            })
  }, letter)

const save = async (page: Page) => {
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.evaluate(() => (window as unknown as { slidesApi: SlidesApi }).slidesApi.save()),
  ])
  return contents(download)
}

/** The changed text in boxes that have the size and the shrink value of the original. */
function withSizesOf(original: Buffer, changed: Buffer): Uint8Array {
  const sizes = /<a:ext cx[^>]*>|<a:normAutofit[^>]*>/g
  const [before, after] = [unzipSync(original), unzipSync(changed)]
  for (const name of Object.keys(after).filter((part) => /slides\/slide\d+\.xml$/.test(part))) {
    const values = strFromU8(before[name]!).match(sizes)!
    after[name] = strToU8(strFromU8(after[name]!).replace(sizes, () => values.shift()!))
  }
  return zipSync(after)
}

test('PowerPoint: Korean text breaks its lines, and a changed box gets its size, as on the desktop', async ({
  page,
}) => {
  const layOut = await desktopLayout()
  const problems = await openKorean(page)
  const width = await page.evaluate(
    async () =>
      (await (window as unknown as { slidesApi: SlidesApi }).slidesApi.getRenderSlides())[0]!
        .widthPx,
  )
  const original = sample('korean.pptx')
  const opened = await layOut(original, width)
  expect(await linesOnPage(page)).toEqual(opened.map((slide) => slide.map((box) => box.lines)))

  await addLetterEverywhere(page, '가')
  const file = await save(page)
  const saved = await layOut(file, width)
  expect(await linesOnPage(page)).toEqual(saved.map((slide) => slide.map((box) => box.lines)))

  const needed = (await layOut(withSizesOf(original, file), width)).flat()
  const seen = { resize: 0, shrink: 0 }
  for (const [i, box] of saved.flat().entries()) {
    const { height, heightOfText, scaleThatFits } = needed[i]!
    if (box.autofit === 'resize') {
      const fits = Math.abs(heightOfText - height) < 1
      expect(box.height, `box ${i}`).toBeCloseTo(fits ? height : heightOfText, 1)
      seen.resize++
    }
    if (box.autofit === 'shrink') {
      expect(box.scale, `box ${i}`).toBeCloseTo(scaleThatFits, 3)
      seen.shrink++
    }
  }
  expect(seen).toEqual({ resize: 21, shrink: 21 })
  expect(problems).toEqual([])
})
