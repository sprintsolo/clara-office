import { expect, type Page } from '@playwright/test'
import { strFromU8, unzipSync } from 'fflate'
import { contents } from './editor'

export async function expectPaperSizeByLocale(page: Page, language: string, paper: string) {
  await page.goto(`/docs.html?lang=${language}`)
  const body = page.locator('.ProseMirror.doc-page')
  await expect(body).toHaveText('', { timeout: 30_000 })
  await body.click()
  await page.keyboard.type('text')
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: /^(저장|Save) ?\(/ }).click()
  const saved = unzipSync(await contents(await download))
  expect(strFromU8(saved['word/document.xml']!)).toContain(paper)
}
