import type { FUniver } from '@univerjs/core/facade'
import type {} from '@univerjs/sheets/facade'
import { expect, type Page } from '@playwright/test'
import { strFromU8, unzipSync } from 'fflate'
import { save } from './editor'

declare global {
  interface Window {
    __genofficeDebugHooks?: boolean
    __genofficeDebug?: { univerAPI: FUniver }
  }
}

export const SHEET = 'xl/worksheets/sheet1.xml'

export const letTestsReadCells = (page: Page) =>
  page.addInitScript(() => {
    window.__genofficeDebugHooks = true
  })

export const range = (page: Page, address: string) =>
  page.evaluateHandle(
    (address) =>
      window.__genofficeDebug!.univerAPI.getActiveWorkbook()!.getActiveSheet().getRange(address),
    address,
  )

export const cell = async (page: Page, address: string) =>
  (await range(page, address)).evaluate((cells) => ({
    value: cells.getValue(),
    formula: cells.getFormula(),
  }))

export async function typeInto(page: Page, address: string, text: string) {
  await (await range(page, address)).evaluate((cells) => void cells.activate())
  await page.keyboard.type(text)
  await page.keyboard.press('Enter')
}

export async function savedCells(page: Page) {
  const xml = strFromU8(unzipSync(await save(page))[SHEET]!)
  return (address: string) => new RegExp(`<c r="${address}".*?</c>`, 's').exec(xml)![0]
}

export const everythingLoaded = (page: Page) =>
  expect(page.getByText('통합 문서를 모두 로드했습니다').first()).toBeVisible({ timeout: 30_000 })
export const focusGrid = (page: Page) =>
  page.locator('canvas[id^=univer-sheet-main-canvas]').click({ position: { x: 300, y: 200 } })
