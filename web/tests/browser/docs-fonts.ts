import { expect, type Page } from '@playwright/test'
import {
  familyVerticalMetrics,
  type FaceVerticalMetrics,
} from '../../../packages/font-metrics/src/index'
import { open } from './editor'

const FAMILIES = [
  'Apple SD Gothic Neo',
  'AppleMyungjo',
  'Arial',
  'Arial Unicode MS',
  'DejaVu Sans',
  'Georgia',
  'GungSeo',
  'Helvetica',
  'Liberation Serif',
  'Malgun Gothic',
  'Noto Sans CJK KR',
  'Times New Roman',
]

export async function openReport(page: Page) {
  const problems = await open(page, 'docs', 'report.docx')
  page.on('console', (message) => {
    if (message.type() === 'error') problems.push(message.text())
  })
  await expect(page.getByText('서부센터는 4월에 지게차')).toBeVisible({ timeout: 30_000 })
  return problems
}

export const askForMetrics = (page: Page, family: string) =>
  page.evaluate(
    (name) =>
      (
        window as unknown as {
          desktop: { fontMetrics(family: string): Promise<FaceVerticalMetrics | null> }
        }
      ).desktop.fontMetrics(name),
    family.toLowerCase(),
  )

const EAST_ASIAN_CODE_PAGES = 0x3e0000
const lineOf = (face: FaceVerticalMetrics) => ({
  ascent: face.hheaAscender / face.unitsPerEm,
  descent: -face.hheaDescender / face.unitsPerEm,
  gap: face.hheaLineGap / face.unitsPerEm,
})
const isEastAsian = (face: FaceVerticalMetrics) =>
  ((face.codePageRange1 ?? 0) & EAST_ASIAN_CODE_PAGES) !== 0

export async function expectInstalledFontsAtScale(page: Page) {
  await openReport(page)
  const installed = FAMILIES.filter((family) => familyVerticalMetrics(family))
  expect(installed).not.toEqual([])
  for (const family of installed) {
    const [measured, inFile] = [await askForMetrics(page, family), familyVerticalMetrics(family)!]
    expect(measured, family).not.toBeNull()
    const [line, expected] = [lineOf(measured!), lineOf(inFile)]
    for (const part of ['ascent', 'descent', 'gap'] as const)
      expect(line[part], `${family} ${part}`).toBeCloseTo(expected[part], 4)
    expect(isEastAsian(measured!), `${family} is East Asian`).toBe(isEastAsian(inFile))
  }
}
