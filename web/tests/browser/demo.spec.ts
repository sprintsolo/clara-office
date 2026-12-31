import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { strFromU8, unzipSync } from 'fflate'
import { preview, type PreviewServer } from 'vite'
import { makeDemo } from '../../scripts/demo.mjs'
import { press } from './application'
import { contents } from './editor'

let folder: string
let server: PreviewServer
test.beforeAll(async () => {
  folder = mkdtempSync(join(tmpdir(), 'clara-office-demo-'))
  await makeDemo(folder)
  server = await preview({ configFile: false, build: { outDir: folder }, preview: { port: 0 } })
})
test.afterAll(async () => {
  await server.close()
  rmSync(folder, { recursive: true })
})

test.use({ locale: 'en-US' })

test('the demo names GenOffice, opens its samples, saves a change and asks no other site for anything', async ({
  page,
}) => {
  const [origin] = server.resolvedUrls!.local
  const problems: string[] = []
  page.on('pageerror', ({ message }) => problems.push(message))
  page.on('response', (response) => {
    if (!response.ok() && response.status() !== 304) problems.push(response.url())
  })
  page.on('request', (request) => {
    if (!/^(data|blob):/.test(request.url()) && !request.url().startsWith(origin!))
      problems.push(request.url())
  })

  await page.goto(origin!)
  await expect(page.getByRole('link', { name: 'GenOffice' })).toHaveAttribute(
    'href',
    'https://github.com/genspark-ai/genoffice',
  )
  for (const [link, shown] of [
    ['Open the budget', 'Workbook fully loaded'],
    ['Open the slides', 'Slide 1 of 3'],
    ['Open the guide', 'Page 1 of 5'],
    ['Open the report', 'Page 1 of 2'],
  ] as const) {
    await page.goto(origin!)
    await page.getByRole('link', { name: link }).click()
    await expect(page.getByText(shown).first()).toBeVisible({ timeout: 30_000 })
  }
  await page.getByText('Open questions').click()
  await page.keyboard.type('changed ')
  const [download] = await Promise.all([page.waitForEvent('download'), press(page, 's')])
  expect(download.suggestedFilename()).toBe('report.docx')
  const parts = unzipSync(await contents(download))
  expect(strFromU8(parts['word/document.xml']!)).toContain('changed ')
  expect(problems).toEqual([])
})
