import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { expect, test, type Page, type TestInfo } from '@playwright/test'
import { unzipSync } from 'fflate'
import { open, sample, save } from './editor'

const COMMAND = fileURLToPath(new URL('../../cli/dist/clara-office.cjs', import.meta.url))

type Parts = Record<string, string>
const parts = (file: Buffer): Parts =>
  Object.fromEntries(
    Object.entries(unzipSync(file))
      .filter(([name]) => !name.endsWith('/'))
      .map(([name, bytes]) => [name, Buffer.from(bytes).toString('latin1')]),
  )

async function changedByTool(
  info: TestInfo,
  name: string,
  tool: string,
  change: Record<string, unknown>,
): Promise<Parts> {
  const folder = info.outputPath('agent')
  mkdirSync(folder, { recursive: true })
  writeFileSync(`${folder}/${name}`, sample(name))
  const client = new Client({ name: 'test', version: '1' })
  const env = { ...process.env, CLARA_OFFICE_AUDIT_LOG: 'off' } as Record<string, string>
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: [COMMAND, 'mcp'],
      cwd: folder,
      env,
    }),
  )
  const answer = await client.callTool({ name: tool, arguments: { file: name, ...change } })
  await client.close()
  expect(answer.isError, JSON.stringify(answer.content)).toBeFalsy()
  return parts(readFileSync(`${folder}/${name}`))
}

const replaceIn = (file: Parts, name: string, from: RegExp, to: string): Parts => {
  expect(file[name]).toMatch(from)
  return { ...file, [name]: file[name]!.replace(from, to) }
}

test('Word: a tool writes the file that the editor saves', async ({ page }, info) => {
  await open(page, 'docs', 'report.docx')
  const caption = page.locator('.ProseMirror p', { hasText: '그림 1. 월별 입고 건수' })
  await expect(caption).toBeVisible({ timeout: 30_000 })
  await caption.click()
  await page.keyboard.press('End')
  await page.keyboard.type('(6월까지)')
  const saved = parts(await save(page))

  const written = await changedByTool(info, 'report.docx', 'docs_apply', {
    ops: [{ op: 'findReplace', find: '월별 입고 건수', replace: '월별 입고 건수(6월까지)' }],
  })
  const withoutTime = (file: Parts) =>
    replaceIn(file, 'docProps/core.xml', /(<dcterms:modified[^>]*>)[^<]*/, '$1')
  expect(withoutTime(written)).toEqual(withoutTime(saved))
})

test('PowerPoint: a tool writes the file that the editor saves', async ({ page }, info) => {
  await open(page, 'slides', 'plan.pptx')
  await expect(page.getByText('plan.pptx').first()).toBeVisible({ timeout: 30_000 })
  const title = { x: 486, y: 300 }
  await page.locator('canvas').last().dblclick({ position: title })
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type('새해 계획')
  await page.keyboard.press('Escape')
  const saved = parts(await save(page))

  const paragraphs = [{ runs: [{ text: '새해 계획' }] }]
  const written = await changedByTool(info, 'plan.pptx', 'slides_apply', {
    ops: [{ op: 'setText', target: { slide: 0, el: 'e_2' }, paragraphs }],
  })
  const withoutRandomId = (file: Parts) =>
    replaceIn(file, 'ppt/slides/slide1.xml', /(<a16:creationId [^>]*id=")[^"]*/g, '$1')
  expect(withoutRandomId(written)).toEqual(withoutRandomId(saved))
})

async function selectCell(page: Page, cell: string) {
  await open(page, 'sheets', 'sales.xlsx')
  await expect(page.getByText('통합 문서를 모두 로드했습니다').first()).toBeVisible({
    timeout: 30_000,
  })
  const address = page.locator('[data-u-comp=defined-name] input')
  // The box shows the address in capitals once the selection has moved there.
  await expect(async () => {
    await address.fill(cell.toLowerCase())
    await address.press('Enter')
    await expect(address).toHaveValue(cell, { timeout: 1000 })
  }).toPass()
}

test('Excel: a tool writes the file that the editor saves', async ({ page }, info) => {
  await selectCell(page, 'C2')
  await page.keyboard.press('ControlOrMeta+b')
  const saved = parts(await save(page))

  const written = await changedByTool(info, 'sales.xlsx', 'sheet_apply', {
    cells: [{ cell: 'C2', style: { bold: true } }],
  })
  expect(written).toEqual(saved)
})

test('Excel: for a typed value the tool stores the results and adds no style', async ({
  page,
}, info) => {
  await selectCell(page, 'C2')
  await page.keyboard.type('5000000')
  await page.keyboard.press('Enter')
  const saved = parts(await save(page))

  const written = await changedByTool(info, 'sales.xlsx', 'sheet_apply', {
    cells: [{ cell: 'C2', value: 5_000_000 }],
  })
  const STYLES = 'xl/styles.xml'
  const SHEET = 'xl/worksheets/sheet1.xml'
  const TOTALS = 'xl/worksheets/sheet2.xml'
  expect(written[STYLES]).toBe(parts(sample('sales.xlsx'))[STYLES])
  expect(written[SHEET]).toContain('<f>C2-D2</f><v>1960000</v>')
  const comparable = (file: Parts) => {
    const results = /(<\/f><v>)[^<]*/g
    const withoutResults = replaceIn(replaceIn(file, SHEET, results, '$1'), TOTALS, results, '$1')
    const withoutStyle = replaceIn(withoutResults, SHEET, /(<c r="C2") s="\d+"/, '$1')
    return { ...withoutStyle, [STYLES]: '' }
  }
  expect(comparable(written)).toEqual(comparable(saved))
})
