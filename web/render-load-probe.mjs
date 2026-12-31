// Draws the samples while other processes keep the processors busy, and says what the page and the PDF had.
import { spawn } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { chromium } from 'playwright-core'
import { buildRender } from './library/render/build.mjs'

const busy = Number(process.argv[2])
const project = process.env.RUNNER_TEMP + '/probe'
const installed = `${project}/node_modules/clara-office-render`
await buildRender(installed)

function look(when) {
  const pages = [...document.querySelectorAll('.pv-page')]
  return [
    when,
    `pages=${pages.length}`,
    `preview=${document.querySelector('.pagination-preview')?.className}`,
    `heights=${pages.map((each) => Math.round(each.getBoundingClientRect().height))}`,
    `fonts=${document.fonts.status}`,
    `print=${matchMedia('print').matches}`,
    `body=${getComputedStyle(document.body).overflow} ${Math.round(document.body.scrollHeight)}`,
    `zoom=${document.documentElement.style.getPropertyValue('--pv-print-zoom')}`,
  ].join(' ')
}
const child = `${installed}/child.cjs`
let text = readFileSync(child, 'utf8')
const change = (from, to) => {
  if (!text.includes(from)) throw new Error(`Not found: ${from}`)
  text = text.replace(from, () => to)
}
const load = /await ([\w.$]+)\.load\(first/.exec(text)[1]
change(
  'await page.emulateMedia({ media: "print" });',
  `const look = ${look}; const note = (words) => process.stderr.write("  " + Math.round(performance.now()) + " " + words + "\\n");
  note(await page.evaluate(look, "start")); await page.emulateMedia({ media: "print" });`,
)
const PRINTING = /return page\.pdf\((\{[\s\S]*?\})\);/
const options = PRINTING.exec(text)[1]
change(
  PRINTING.exec(text)[0],
  `note(await page.evaluate(look, "before"));
  const printed1 = await page.pdf(${options});
  const count = async (pdf) => (await ${load}.load(pdf)).getPageCount();
  note("PDF pages " + (await count(printed1)));
  note(await page.evaluate(look, "after"));
  for (let again = 0; again < 3 && (await count(printed1)) === 1; again++)
    note("PDF pages again " + (await count(await page.pdf(${options}))));
  return printed1;`,
)
writeFileSync(child, text)
const index = `${installed}/index.cjs`
writeFileSync(
  index,
  readFileSync(index, 'utf8').replaceAll(
    /(child\.stderr\.setEncoding\("utf8"\)\.on\("data", \((\w+)\) => \{)/g,
    '$1process.stderr.write($2);',
  ),
)

const { render } = createRequire(`${project}/x.js`)('clara-office-render')
const others = Array.from({ length: busy }, () =>
  spawn(process.execPath, ['-e', 'for(;;);'], { stdio: 'ignore' }),
)
const end = performance.now() + 14 * 60_000
const counts = {}
for (let turn = 0; performance.now() < end; turn++)
  for (const name of ['report.docx', 'sales.xlsx']) {
    const source = new Uint8Array(readFileSync(`tests/samples/${name}`))
    const started = performance.now()
    const answer = await render(
      { source, as: { pictures: 'all' } },
      { chromium: chromium.executablePath(), timeMs: 280_000 },
    )
    const said = `${name} ${answer.status} ${answer.reason ?? ''} pages=${answer.files?.length} leftOut=${JSON.stringify(answer.leftOut)}`
    counts[said] = (counts[said] ?? 0) + 1
    console.log(turn, said, Math.round(performance.now() - started), 'ms')
  }
for (const other of others) other.kill()
console.log(counts)
