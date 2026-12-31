/** Makes guide.pdf, scanned.pdf and stamp.png: `node make_pdf.mjs`, with a Playwright browser for the pictures. */
import { writeFileSync } from 'node:fs'
import { chromium } from '@playwright/test'
import { steadyChrome } from '../browser/chrome.ts'
import { samplePdf, scannedPdf } from '../../scripts/sample-pdf.mjs'

const write = (name, bytes) => writeFileSync(new URL(name, import.meta.url), bytes)
write('guide.pdf', await samplePdf())

const browser = await chromium.launch(steadyChrome)
const page = await browser.newPage({ viewport: { width: 620, height: 877 } })
await page.setContent(
  '<body style="margin:60px;font:22px serif"><h1>Delivery note</h1><p>Forty sacks of rye flour</p>',
)
write('scanned.pdf', await scannedPdf(await page.screenshot({ type: 'jpeg', quality: 60 })))
await page.setViewportSize({ width: 120, height: 120 })
await page.setContent(
  '<body style="margin:4px"><svg viewBox="0 0 40 40"><circle cx="20" cy="20" r="17" fill="none" stroke="#c22" stroke-width="3"/><path d="m11 20 6 7 12-14" fill="none" stroke="#c22" stroke-width="3"/></svg>',
)
write('stamp.png', await page.screenshot())
await browser.close()
