import { expect, test } from '@playwright/test'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { steadyChrome } from './chrome'
import { open, sample } from './editor'

test.use({
  launchOptions: { ...steadyChrome, args: ['--force-device-scale-factor=2'] },
  viewport: null,
})

test('Word: a line of a long document is as high on the paper as on a screen of high density', async ({
  page,
}) => {
  test.setTimeout(120_000)
  const files = unzipSync(sample('report.docx'))
  const xml = strFromU8(files['word/document.xml']!)
  const lines = Array.from(
    { length: 300 },
    (_, index) => `<w:p><w:r><w:t>L${index} 歷史 물류 history</w:t></w:r></w:p>`,
  )
  const start = xml.indexOf('<w:body>') + '<w:body>'.length
  files['word/document.xml'] = strToU8(
    (xml.slice(0, start) + lines.join('') + xml.slice(xml.lastIndexOf('<w:sectPr>'))).replace(
      /<w:docGrid [^>]*>/,
      '',
    ),
  )
  await page.addInitScript(() => {
    window.print = () => Object.assign(window, { printing: true })
  })
  await open(page, 'docs', 'printed.docx', Buffer.from(zipSync(files)))
  await expect(page.locator('.status-page')).toContainText('/', { timeout: 60_000 })
  expect(await page.evaluate(() => devicePixelRatio)).toBe(2)
  await page.keyboard.press('ControlOrMeta+p')
  const dialog = page.locator('.print-dialog')
  const button = dialog.getByRole('button', { name: '인쇄', exact: true })
  await expect(button).toBeEnabled({ timeout: 60_000 })
  const onScreen = await page.locator('.pagination-preview .pv-page').evaluateAll((all) =>
    all.map((sheet) => {
      const top = sheet.getBoundingClientRect().top
      const lines = [...sheet.querySelectorAll('.doc-page p')].map((line) => ({
        name: line.textContent!.split(' ')[0]!,
        bottom: line.getBoundingClientRect().bottom - top,
      }))
      return lines
    }),
  )
  await button.click()
  await page.waitForFunction(() => 'printing' in window)
  const printed = await page.pdf({ preferCSSPageSize: true })
  await expect(dialog).toHaveCount(0)
  const { promise } = getDocument({ data: new Uint8Array(printed) })
  const pdf = await promise
  const distances: number[] = []
  for (const number of [1, pdf.numPages]) {
    const sheet = await pdf.getPage(number)
    const { items } = await sheet.getTextContent()
    const height = sheet.getViewport({ scale: 1 }).height
    for (const item of items) {
      if (!('str' in item)) continue
      const line = onScreen[number - 1]!.find(({ name }) => name === item.str.trim().split(' ')[0])
      if (line) distances.push(line.bottom - (height - item.transform[5]) / 0.75)
    }
  }
  expect(pdf.numPages).toBeGreaterThan(5)
  expect(distances.length).toBeGreaterThan(20)
  expect(Math.max(...distances) - Math.min(...distances)).toBeLessThan(1.5)
})
