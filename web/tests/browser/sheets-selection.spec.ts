import { expect, test, type Page } from '@playwright/test'
import { open } from './editor'

const grid = (page: Page) => page.locator('canvas[id^=univer-sheet-main-canvas]')

const ribbon = async (page: Page) => ({
  font: await page.getByRole('textbox', { name: '글꼴', exact: true }).inputValue(),
  bold: await page
    .locator('button[aria-label="굵게"]')
    .evaluate((button) => button.classList.contains('is-active')),
})

const greenLabels = (page: Page) =>
  grid(page).evaluate((element) => {
    const canvas = element as HTMLCanvasElement
    const scale = canvas.width / canvas.clientWidth
    const insideColumnHeader = [0, 5, canvas.clientWidth, 8] as const
    const insideRowHeader = [4, 0, 24, canvas.clientHeight] as const
    const greenPixels = (area: readonly [number, number, number, number]) => {
      const [x, y, width, height] = area.map((length) => Math.round(length * scale))
      const { data } = canvas.getContext('2d')!.getImageData(x!, y!, width!, height!)
      return Array.from({ length: data.length / 4 }, (_, pixel) => pixel)
        .filter((pixel) => data[pixel * 4 + 1]! - data[pixel * 4]! > 60)
        .map((pixel) => ({ x: (pixel % width!) / scale, y: Math.floor(pixel / width!) / scale }))
    }
    const middle = (places: number[]) =>
      places.length && Math.round((Math.min(...places) + Math.max(...places)) / 2)
    return {
      column: middle(greenPixels(insideColumnHeader).map(({ x }) => x)),
      row: middle(greenPixels(insideRowHeader).map(({ y }) => y)),
    }
  })

test('Excel: the ribbon and the headers follow a selection before any timer of seconds is due', async ({
  page,
}) => {
  await page.addInitScript(() => {
    const { setTimeout } = window
    const never = 2 ** 31 - 1
    window.setTimeout = ((run: TimerHandler, delay = 0, ...args: unknown[]) =>
      setTimeout(run, delay < 3_000 ? delay : never, ...args)) as typeof setTimeout
  })
  const problems = await open(page, 'sheets', 'sales.xlsx')
  await expect(page.getByText('통합 문서를 모두 로드했습니다').first()).toBeVisible({
    timeout: 30_000,
  })
  await expect.poll(() => ribbon(page)).toEqual({ font: 'Calibri', bold: true })
  const first = await greenLabels(page)
  expect(Math.min(first.column, first.row)).toBeGreaterThan(0)

  const bodyCell = { x: 145, y: 97 }
  await grid(page).click({ position: bodyCell })
  await expect.poll(() => ribbon(page)).toEqual({ font: 'Calibri', bold: false })
  await expect
    .poll(async () => Math.abs((await greenLabels(page)).column - bodyCell.x))
    .toBeLessThan(25)
  await expect
    .poll(async () => Math.abs((await greenLabels(page)).row - bodyCell.y))
    .toBeLessThan(12)

  await grid(page).click({ position: { x: first.column, y: first.row } })
  await expect.poll(() => ribbon(page)).toEqual({ font: 'Calibri', bold: true })
  await expect.poll(() => greenLabels(page)).toEqual(first)
  expect(problems).toEqual([])
})
