import { execFileSync, spawn, type ChildProcess } from 'node:child_process'
import { once } from 'node:events'
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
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
import { isReady } from './pdf'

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

async function start(folder: string, origin: string): Promise<ChildProcess> {
  const server = spawn(process.execPath, ['server.mjs'], { cwd: folder, stdio: 'inherit' })
  const answers = () =>
    fetch(origin).then(
      () => true,
      () => false,
    )
  await expect.poll(answers).toBe(true)
  return server
}
async function stop(server: ChildProcess) {
  const ended = once(server, 'exit')
  server.kill()
  await ended
}

test.describe.configure({ mode: 'serial' })
let folder: string
test.beforeAll(() => {
  folder = mkdtempSync(join(tmpdir(), 'clara-office-readme-'))
  mkdirSync(join(folder, 'clara-office/web/release'), { recursive: true })
  makePackage(join(folder, 'clara-office/web/release'))
})
test.afterAll(() => rmSync(folder, { recursive: true }))

test('the server of the README sends what the PDF editor needs', async ({ page }) => {
  const readme = readFileSync(join(REPO, 'README.md'), 'utf8')
  const own = join(folder, 'pdf-page')
  mkdirSync(join(own, 'public/files'), { recursive: true })
  symlinkSync(join(REPO, 'web/dist'), join(own, 'public/office'))
  copyFileSync(join(REPO, 'web/tests/samples/guide.pdf'), join(own, 'public/files/report.pdf'))
  const port = String(await freePort())
  const write = (file: string, text: string) =>
    writeFileSync(
      join(own, file),
      codeWith(text, readme)
        .replaceAll('8080', port)
        .replaceAll('report.docx', 'report.pdf')
        .replace("editor: 'word'", "editor: 'pdf'"),
    )
  write('public/index.html', 'public/index.html')
  write('server.mjs', '// server.mjs')
  const running = await start(own, `http://localhost:${port}`)
  try {
    await page.goto(`http://localhost:${port}`)
    await isReady(page.frameLocator('iframe'))
  } finally {
    await stop(running)
  }
})

for (const name of ['README.md', 'README.ko.md'])
  test(`${name}: its page opens and saves, and an agent works on it`, async ({ page }) => {
    test.slow()
    const readme = readFileSync(join(REPO, name), 'utf8')
    const own = join(folder, 'my-page')
    rmSync(own, { recursive: true, force: true })
    execFileSync('bash', ['-ec', codeWith('npm init', readme)], {
      cwd: join(folder, 'clara-office/web'),
      env: { ...process.env, npm_config_offline: 'true', CLARA_OFFICE_AUDIT_LOG: 'off' },
    })
    const fromPackage = `import { embedEditor } from 'clara-office'; process.stdout.write(typeof embedEditor)`
    const run = ['--input-type=module', '-e', fromPackage]
    expect(execFileSync(process.execPath, run, { cwd: own, encoding: 'utf8' })).toBe('function')

    const port = String(await freePort())
    const origin = `http://localhost:${port}`
    const write = (file: string, code: string) =>
      writeFileSync(join(own, file), code.replaceAll('8080', port))
    const html = codeWith('public/index.html', readme)
    const server = codeWith('// server.mjs', readme)
    write('public/index.html', html)
    write('server.mjs', server)

    const saved = () => readFileSync(join(own, 'public/files/report.docx'))
    const before = saved()
    const text = () => changedParts(before, saved()).after('word/document.xml')
    const document = page.frameLocator('iframe').locator('.ProseMirror').first()

    let running = await start(own, origin)
    try {
      await page.goto(origin)
      await document.getByText('My report').click()
      await page.keyboard.press('Home')
      await page.keyboard.type(BY_PERSON)
      await press(page, 's')
      await expect.poll(text).toContain(BY_PERSON)
      expect((await fetch(`${origin}//`)).status).toBe(404)
      expect((await fetch(origin)).status).toBe(200)
    } finally {
      await stop(running)
    }

    const onPage = `${codeWith('EventSource', readme)}</script>`
    write('public/index.html', html.replace('</script>', onPage))
    write('agent.mjs', codeWith('// agent.mjs', readme))
    const [atTop, inTry] = codeWith('await serveAgent', readme).trim().split('\n')
    write('server.mjs', `${atTop}\n${server.replace('try {', `try {\n${inTry}\n`)}`)
    symlinkSync(
      join(REPO, 'node_modules/@modelcontextprotocol'),
      join(own, 'node_modules/@modelcontextprotocol'),
    )
    running = await start(own, origin)
    try {
      const agent = new Client({ name: 'an agent', version: '1' })
      await agent.connect(new StreamableHTTPClientTransport(new URL(`${origin}/mcp`)))
      const { tools } = await agent.listTools()
      expect(tools.map(({ name }) => name)).toContain('insert_content')
      const call = async (name: string, input = {}) =>
        JSON.stringify(await agent.callTool({ name, arguments: input }))
      expect(await call('read_document')).toContain('not open in the browser')
      const crossSite: [string, RequestInit][] = [
        ['/calls', { headers: { 'Sec-Fetch-Site': 'cross-site' } }],
        ['/mcp', { method: 'POST', headers: { Origin: 'http://example.com' } }],
      ]
      for (const [path, request] of crossSite)
        expect((await fetch(origin + path, request)).status, path).toBe(403)

      const connected = page.waitForResponse(`${origin}/calls`)
      await page.goto(origin)
      expect((await connected).status()).toBe(200)
      expect((await fetch(`${origin}/calls`)).status).toBe(409)

      await expect.poll(() => call('read_document')).toContain(BY_PERSON)
      await call('insert_content', { html: `<p>${BY_AGENT}</p>`, afterBlockIndex: 0 })
      await expect(document.getByText(BY_AGENT)).toBeVisible()
      await call('save_document')
      await expect.poll(text).toContain(BY_AGENT)
    } finally {
      await stop(running)
    }
  })
