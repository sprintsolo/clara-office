import { execFileSync, spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { createServer, type AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { expect, test } from '@playwright/test'
import { makePackage } from '../../scripts/package.mjs'
import { press } from './application'
import { changedParts } from './editor'

const REPO = fileURLToPath(new URL('../../../', import.meta.url))
const BY_PERSON = 'typed by a person '
const BY_AGENT = 'written by an agent'

/** The code of a README that holds the text, without the indentation of the list it is in. */
function codeWith(text: string, readme: string): string {
  const blocks = [...readme.matchAll(/^( *)```\w+\n([\s\S]*?)^ *```$/gm)]
  const [, indentation, code] = blocks.find(([, , code]) => code!.includes(text))!
  return code!.replaceAll(new RegExp(`^${indentation}`, 'gm'), '')
}

const freePort = () =>
  new Promise<number>((resolve) => {
    const probe = createServer().listen(0, () => {
      const { port } = probe.address() as AddressInfo
      probe.close(() => resolve(port))
    })
  })

test.describe.configure({ mode: 'serial' })
let folder: string
test.beforeAll(() => {
  folder = mkdtempSync(join(tmpdir(), 'clara-office-readme-'))
  mkdirSync(join(folder, 'clara-office/web/release'), { recursive: true })
  makePackage(join(folder, 'clara-office/web/release'))
})
test.afterAll(() => rmSync(folder, { recursive: true }))

for (const name of ['README.md', 'README.ko.md'])
  test(`${name}: its page opens and saves, and an agent works on it`, async ({ page }) => {
    const readme = readFileSync(join(REPO, name), 'utf8')
    const own = join(folder, 'my-page')
    rmSync(own, { recursive: true, force: true })
    execFileSync('bash', ['-ec', codeWith('npm init', readme)], {
      cwd: join(folder, 'clara-office/web'),
      env: { ...process.env, npm_config_offline: 'true', CLARA_OFFICE_AUDIT_LOG: 'off' },
    })
    const port = String(await freePort())
    const write = (file: string, code: string) =>
      writeFileSync(join(own, file), code.replaceAll('8080', port))
    const onPage = `${codeWith('EventSource', readme)}</script>`
    write('public/index.html', codeWith('public/index.html', readme).replace('</script>', onPage))
    write('agent.mjs', codeWith('// agent.mjs', readme))
    const [atTop, inTry] = codeWith('await serveAgent', readme).trim().split('\n')
    const server = codeWith('// server.mjs', readme).replace('try {', `try {\n${inTry}\n`)
    write('server.mjs', `${atTop}\n${server}`)
    symlinkSync(
      join(REPO, 'node_modules/@modelcontextprotocol'),
      join(own, 'node_modules/@modelcontextprotocol'),
    )

    const running = spawn(process.execPath, ['server.mjs'], { cwd: own, stdio: 'inherit' })
    try {
      const origin = `http://localhost:${port}`
      await expect
        .poll(() =>
          fetch(origin).then(
            ({ ok }) => ok,
            () => false,
          ),
        )
        .toBe(true)
      const agent = new Client({ name: 'an agent', version: '1' })
      await agent.connect(new StreamableHTTPClientTransport(new URL(`${origin}/mcp`)))
      const call = async (name: string, input = {}) =>
        JSON.stringify(await agent.callTool({ name, arguments: input }))
      expect(await call('read_document')).toContain('not open in the browser')

      const saved = () => readFileSync(join(own, 'public/files/report.docx'))
      const before = saved()
      const text = () => changedParts(before, saved()).after('word/document.xml')
      const connected = page.waitForRequest(`${origin}/calls`)
      await page.goto(origin)
      await connected
      const document = page.frameLocator('iframe').locator('.ProseMirror').first()
      await document.getByText('My report').click()
      await page.keyboard.press('Home')
      await page.keyboard.type(BY_PERSON)
      await press(page, 's')
      await expect.poll(text).toContain(BY_PERSON)

      await expect.poll(() => call('read_document')).toContain(BY_PERSON)
      await call('insert_content', { html: `<p>${BY_AGENT}</p>`, afterBlockIndex: 0 })
      await expect(document.getByText(BY_AGENT)).toBeVisible()
      await call('save_document')
      await expect.poll(text).toContain(BY_AGENT)

      const stranger = await fetch(`${origin}/mcp`, { headers: { Origin: 'http://example.com' } })
      expect(stranger.status).toBe(403)
    } finally {
      running.kill()
    }
  })
