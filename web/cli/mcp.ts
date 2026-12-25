import { Console } from 'node:console'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { createContext, disposeContext } from '../../packages/cli/src/mcp/run'
import { createMcpServer } from '../../packages/cli/src/mcp/server'
import type { CommandContext } from '../../packages/cli/src/registry'
import { registry } from './commands'
import { callsFinished, startNoMoreCalls } from './mcp-tools'

const PROTOCOL_MESSAGES = process.stdout
const DIAGNOSTICS = process.stderr

export async function serve({ cwd, env, log }: CommandContext): Promise<void> {
  globalThis.console = new Console(DIAGNOSTICS)
  const nobodyReadsThem = () => {}
  DIAGNOSTICS.on('error', nobodyReadsThem)
  const context = createContext({ cwd, env, log })
  const stop = async (signal: NodeJS.Signals) => {
    startNoMoreCalls()
    await callsFinished()
    disposeContext(context)
    process.kill(process.pid, signal)
  }
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.once(signal, stop)
  try {
    const { server } = await createMcpServer(context, { registry })
    const clientLeft = new Promise<unknown>((resolve, reject) => {
      process.stdin.once('end', resolve).once('error', resolve)
      PROTOCOL_MESSAGES.on('error', resolve)
      server.onclose = () => reject(new Error('the connection was closed'))
    })
    server.onerror = (error) => log(`clara-office: ${error.message}`)
    await server.connect(new StdioServerTransport(process.stdin, PROTOCOL_MESSAGES))
    await clientLeft
  } finally {
    await callsFinished()
    disposeContext(context)
  }
}
