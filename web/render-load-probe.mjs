// Turns a Word file of four pages into a PDF while other processes keep the processors busy.
import { spawn } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { chromium } from 'playwright-core'
import { PDFDocument } from 'pdf-lib'
import { buildRender } from './library/render/build.mjs'

const project = process.env.RUNNER_TEMP + '/probe'
await buildRender(`${project}/node_modules/clara-office-render`)
const { render } = createRequire(`${project}/x.js`)('clara-office-render')
const others = Array.from({ length: Number(process.argv[2]) }, () =>
  spawn(process.execPath, ['-e', 'for(;;);'], { stdio: 'ignore' }),
)
const source = new Uint8Array(readFileSync('tests/samples/report.docx'))
const end = performance.now() + 14 * 60_000
const counts = {}
while (performance.now() < end) {
  const answer = await render(
    { source, as: 'pdf' },
    { chromium: chromium.executablePath(), timeMs: 280_000 },
  )
  const pages = answer.files && (await PDFDocument.load(answer.files[0].bytes)).getPageCount()
  const said = `RESULT ${answer.status} ${answer.reason ?? ''} pages=${pages}`
  counts[said] = (counts[said] ?? 0) + 1
}
for (const other of others) other.kill()
console.log(counts)
