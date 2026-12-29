import { fileURLToPath } from 'node:url'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import { expect, type Page } from '@playwright/test'
import type { Description } from '../../runtime/agent-protocol'
import { CONNECT_AGENT } from '../../runtime/protocol'
import { workerOf } from './editor'
import { choose } from './menu'

const COMMAND = fileURLToPath(new URL('../../cli/dist/clara-office.cjs', import.meta.url))

export type Listed = { document: string } & Description
export type Agent = Awaited<ReturnType<typeof startAgent>>

export async function startAgent(site: string) {
  const client = new Client({ name: 'an agent', version: '1' })
  await client.connect(
    new StdioClientTransport({ command: process.execPath, args: [COMMAND, 'connect', site] }),
  )
  async function call(name: string, input: object = {}) {
    const { content, isError } = (await client.callTool({
      name,
      arguments: { ...input },
    })) as CallToolResult
    const [first] = content
    return { refused: isError === true, text: first?.type === 'text' ? first.text : '' }
  }
  async function ok(name: string, input: object = {}): Promise<string> {
    const { refused, text } = await call(name, input)
    expect(refused, `${name}: ${text}`).toBe(false)
    return text
  }
  return {
    call,
    ok,
    code: async () => /\d+(?:-[a-z0-9]{4}){5}/.exec(await ok('get_connection_code'))![0],
    list: async () => JSON.parse(await ok('list_open_documents')) as Listed[],
    close: () => client.close(),
  }
}

export const agentDialog = (page: Page) => page.locator('dialog.co-agent')
export const connectedButton = (page: Page) =>
  page.getByRole('button', { name: '에이전트 연결됨', exact: true }).last()

export const askToConnectInAnyLanguage = (page: Page, editor: string) =>
  workerOf(page, editor).evaluate(
    (channel) => postMessage({ type: 'event', channel, args: [] }),
    CONNECT_AGENT,
  )

export async function giveCode(page: Page, code: string): Promise<void> {
  await choose(page, '도움말', '에이전트 연결…')
  await agentDialog(page).getByRole('textbox', { name: '연결 코드' }).fill(code)
  await agentDialog(page).getByRole('button', { name: '연결', exact: true }).click()
}
export async function connect(page: Page, agent: Agent): Promise<string> {
  const before = (await agent.list()).map(({ document }) => document)
  await giveCode(page, await agent.code())
  await expect(connectedButton(page)).toBeVisible()
  await expect(agentDialog(page)).toHaveCount(0)
  const added = (await agent.list()).filter(({ document }) => !before.includes(document))
  expect(added).toHaveLength(1)
  return added[0]!.document
}
