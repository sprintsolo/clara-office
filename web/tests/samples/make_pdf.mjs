/** Makes guide.pdf and scanned.pdf: `node make_pdf.mjs`, with a Playwright browser for the picture. */
import { writeFileSync } from 'node:fs'
import { chromium } from '@playwright/test'
import { samplePdf, scannedPdf } from '../../scripts/sample-pdf.mjs'

const write = (name, bytes) => writeFileSync(new URL(name, import.meta.url), bytes)
write('guide.pdf', await samplePdf())

const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL })
const page = await browser.newPage({ viewport: { width: 620, height: 877 } })
await page.setContent(
  '<body style="margin:60px;font:22px serif"><h1>Delivery note</h1><p>Forty sacks of rye flour</p>',
)
write('scanned.pdf', await scannedPdf(await page.screenshot({ type: 'jpeg', quality: 60 })))
await browser.close()
