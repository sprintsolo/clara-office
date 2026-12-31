import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { basename, extname, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js'

const EDITORS = { '.docx': 'word', '.xlsx': 'excel', '.pptx': 'powerpoint', '.pdf': 'pdf' }
const TYPES = {
  '.css': 'text/css',
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.wasm': 'application/wasm',
}
const office = fileURLToPath(new URL('../../dist/', import.meta.url))
if (!existsSync(join(office, 'agent-tools.js'))) {
  console.error('web/dist has no editors. Run "npm run build" in web first.')
  process.exit(1)
}
const { agentTools } = await import(new URL('../../dist/agent-tools.js', import.meta.url))

const documents = new Map()
const paths = process.argv.slice(2)
for (const path of paths) {
  if (!existsSync(path)) {
    console.error(`There is no file ${path}.`)
    process.exit(1)
  }
  documents.set(EDITORS[extname(path)], { name: basename(path), path: resolve(path) })
}
if (paths.length === 0 || documents.size < paths.length || documents.has(undefined)) {
  console.error('Usage: node server.mjs [report.docx] [budget.xlsx] [plan.pptx] [guide.pdf]')
  process.exit(1)
}
const tools = [...documents.keys()].flatMap((editor) => agentTools[editor])

let page
let calls = 0
const waiting = new Map()
function connectPage(response) {
  if (page) return response.writeHead(409).end()
  page = response
  response.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store' })
  response.write(': connected\n\n')
  response.on('close', () => {
    page = undefined
    for (const call of waiting.values())
      call.reject(new Error('The page was closed. The change may or may not have been made.'))
    waiting.clear()
  })
}
const askPage = (name, input) =>
  new Promise((resolve, reject) => {
    if (!page) throw new Error('No page has the documents open. Ask the user to open it.')
    const id = ++calls
    const editor = [...documents.keys()].find((each) =>
      agentTools[each].some((tool) => tool.name === name),
    )
    waiting.set(id, { resolve, reject })
    page.write(`data: ${JSON.stringify({ id, editor, name, input })}\n\n`)
  })
function answer({ id, value, error }) {
  const call = waiting.get(id)
  waiting.delete(id)
  if (error === undefined) call?.resolve(value)
  else call?.reject(new Error(error))
}

async function serveAgent(request, response) {
  const server = new Server(
    { name: 'open-documents', version: '1.0.0' },
    { capabilities: { tools: {} } },
  )
  server.setRequestHandler(ListToolsRequestSchema, () => ({ tools }))
  server.setRequestHandler(CallToolRequestSchema, async ({ params }) => {
    const text = (text, isError = false) => ({ content: [{ type: 'text', text }], isError })
    if (!tools.some(({ name }) => name === params.name))
      return text(`There is no tool ${params.name}.`, true)
    try {
      return text(JSON.stringify(await askPage(params.name, params.arguments)) ?? 'done')
    } catch (error) {
      return text(error.message, true)
    }
  })
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined })
  response.on('close', () => server.close())
  await server.connect(transport)
  await transport.handleRequest(request, response)
}

async function bytesOf(request) {
  const parts = []
  for await (const part of request) parts.push(part)
  return Buffer.concat(parts)
}
function sendFile(response, path) {
  response
    .writeHead(200, { 'Content-Type': TYPES[extname(path)] ?? 'application/octet-stream' })
    .end(readFileSync(path))
}
async function serveRequest(request, response) {
  const { method } = request
  const path = decodeURIComponent(new URL(request.url, origin).pathname)
  if (path === '/mcp')
    return method === 'POST' ? serveAgent(request, response) : response.writeHead(405).end()
  if (path === '/calls') return connectPage(response)
  if (path === '/answers' && method === 'POST') {
    answer(JSON.parse(await bytesOf(request)))
    return response.writeHead(204).end()
  }
  if (path === '/documents')
    return response
      .writeHead(200, { 'Content-Type': TYPES['.json'] })
      .end(JSON.stringify([...documents].map(([editor, { name }]) => ({ editor, name }))))
  const document = documents.get(path.replace(/^\/documents\//, ''))
  if (document && method === 'PUT') {
    writeFileSync(`${document.path}.new`, await bytesOf(request))
    renameSync(`${document.path}.new`, document.path)
    return response.writeHead(204).end()
  }
  if (document) return sendFile(response, document.path)
  if (path === '/') return sendFile(response, fileURLToPath(new URL('index.html', import.meta.url)))
  const file = resolve(office, `.${path.replace(/^\/office/, '')}`)
  if (path.startsWith('/office/') && file.startsWith(office.replace(/[\\/]$/, sep)))
    if (extname(file) && existsSync(file)) return sendFile(response, file)
  response.writeHead(404).end()
}

let origin
const http = createServer((request, response) => {
  const { host, origin: from } = request.headers
  const isFromAnotherSite =
    `http://${host}` !== origin ||
    (from !== undefined && from !== origin) ||
    ['cross-site', 'same-site'].includes(request.headers['sec-fetch-site'])
  if (isFromAnotherSite) return response.writeHead(403).end()
  serveRequest(request, response).catch((error) => {
    console.error(error)
    if (!response.headersSent) response.writeHead(500)
    response.end()
  })
})
http.listen(Number(process.env.PORT ?? 5190), '127.0.0.1', () => {
  origin = `http://127.0.0.1:${http.address().port}`
  console.log(`Open ${origin}`)
  console.log(`claude mcp add --transport http open-documents ${origin}/mcp`)
})
