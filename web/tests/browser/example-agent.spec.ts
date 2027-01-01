import { spawn } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import { expect, test } from '@playwright/test'
import { SHEET } from './application'
import { changedParts, sample } from './editor'
import { GUIDE, textOf } from './pdf'

const SERVER = fileURLToPath(new URL('../../examples/agent/server.mjs', import.meta.url))
const FILES = ['report.docx', 'sales.xlsx', 'plan.pptx']
const BY_AGENT = 'written from outside the browser'

test('an agent outside the browser changes the documents that a page has open', async ({
  page,
}, info) => {
  const paths = FILES.map((name) => info.outputPath(name))
  FILES.forEach((name, index) => writeFileSync(paths[index]!, sample(name)))
  const pdf = info.outputPath(GUIDE.name)
  writeFileSync(pdf, GUIDE.bytes)
  const server = spawn(process.execPath, [SERVER, ...paths, pdf], {
    env: { ...process.env, PORT: '0' },
  })
  try {
    const origin = await new Promise<string>((resolve, reject) => {
      server.stdout.on('data', (said) => resolve(/http:\S+/.exec(String(said))![0]))
      server.stderr.on('data', (said) => reject(new Error(String(said))))
    })
    const agent = new Client({ name: 'an agent', version: '1' })
    await agent.connect(new StreamableHTTPClientTransport(new URL(`${origin}/mcp`)))
    const call = async (name: string, input = {}) => {
      const { content, isError } = (await agent.callTool({
        name,
        arguments: input,
      })) as CallToolResult
      const [answer] = content
      return { text: answer?.type === 'text' ? answer.text : '', refused: isError }
    }
    expect((await agent.listTools()).tools.length).toBe(70)
    expect((await call('read_deck')).text).toContain('No page has the documents open')

    await page.goto(origin)
    const allowed = page.getByRole('checkbox')
    await expect(allowed).toBeEnabled({ timeout: 30_000 })
    await expect.poll(async () => (await call('read_deck')).text).toContain('does not allow agents')
    await allowed.check()

    const deck = await call('read_deck')
    const { slides } = JSON.parse(deck.text) as { slides: { elements: { id: string }[] }[] }
    const target = { slide: 0, el: slides[0]!.elements[1]!.id }
    const calls: [name: string, input?: object][] = [
      ['read_document'],
      ['insert_content', { html: `<p>${BY_AGENT}</p>`, afterBlockIndex: 11 }],
      [
        'apply_sheet_ops',
        { ops: [{ op: 'set_cell', sheet: '매출', address: 'H20', value: BY_AGENT }] },
      ],
      [
        'apply_slide_ops',
        { ops: [{ op: 'setText', target, paragraphs: [{ runs: [{ text: BY_AGENT }] }] }] },
      ],
      ['go_to_range', { range: 'H20' }],
      ['insert_text', { page: 5, text: BY_AGENT, x: 100, y: 500 }],
      ['goto_page', { page: 5 }],
      ['save_document'],
      ['save_sheet'],
      ['save_deck'],
      ['save_pdf'],
    ]
    for (const [name, input] of calls)
      expect(await call(name, input), name).not.toMatchObject({ refused: true })
    await page.screenshot({ path: info.outputPath('page.png') })

    const changedIn = [
      ['docProps/core.xml', 'word/document.xml'],
      [SHEET],
      ['ppt/slides/slide1.xml'],
    ]
    paths.forEach((path, index) => {
      const saved = changedParts(sample(FILES[index]!), readFileSync(path))
      expect(saved.changed).toEqual(changedIn[index])
      expect(saved.after(changedIn[index]!.at(-1)!)).toContain(BY_AGENT)
    })

    expect(await textOf(readFileSync(pdf), 5)).toContain(BY_AGENT)

    const second = await page.context().newPage()
    await second.goto(origin)
    await expect(second.getByText('another tab has the connection')).toBeVisible({
      timeout: 30_000,
    })
    await expect(second.getByRole('checkbox')).toBeDisabled()
    await second.close()
    expect(await call('read_deck')).not.toMatchObject({ refused: true })

    const elsewhere = { method: 'POST', headers: { Origin: 'https://example.com' } }
    expect((await fetch(`${origin}/mcp`, elsewhere)).status).toBe(403)
    const picture = { headers: { 'Sec-Fetch-Site': 'cross-site' } }
    expect((await fetch(`${origin}/calls`, picture)).status).toBe(403)
    await agent.close()
  } finally {
    server.kill()
  }
})
