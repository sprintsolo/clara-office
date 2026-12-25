import { createReadStream, existsSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { dirname, extname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const dist = resolve(here, '../../dist')
const port = Number(process.argv[2] ?? process.env.PORT ?? 4173)

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.wasm': 'application/wasm',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
}

const files = new Map()
let nextId = 0

createServer((req, res) => {
  const url = new URL(req.url ?? '/', `http://localhost:${port}`)
  if (req.method === 'POST' && url.pathname === '/__upstream_file') {
    let body = ''
    req.setEncoding('utf8')
    req.on('data', (chunk) => {
      body += chunk
    })
    req.on('end', () => {
      try {
        const { path } = JSON.parse(body)
        if (typeof path !== 'string' || !path) throw new Error('missing path')
        const id = String(++nextId)
        files.set(id, path)
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ id }))
      } catch {
        res.writeHead(400)
        res.end()
      }
    })
    return
  }
  if (req.method === 'DELETE' && url.pathname.startsWith('/__upstream_file/')) {
    files.delete(url.pathname.slice('/__upstream_file/'.length))
    res.writeHead(204)
    res.end()
    return
  }
  if (url.pathname.startsWith('/__upstream_files/')) {
    const id = url.pathname.split('/')[2] ?? ''
    const filePath = files.get(id)
    if (!filePath || !existsSync(filePath)) {
      res.writeHead(404)
      res.end()
      return
    }
    const stat = statSync(filePath)
    res.writeHead(200, {
      'Content-Type': 'application/octet-stream',
      'Content-Length': String(stat.size),
    })
    createReadStream(filePath).pipe(res)
    return
  }

  const target = resolve(dist, decodeURIComponent(url.pathname).replace(/^\/+/, ''))
  if (!target.startsWith(`${dist}/`) || !existsSync(target) || !statSync(target).isFile()) {
    res.writeHead(404)
    res.end()
    return
  }
  const stat = statSync(target)
  res.writeHead(200, {
    'Content-Type': MIME[extname(target).toLowerCase()] ?? 'application/octet-stream',
    'Content-Length': String(stat.size),
  })
  createReadStream(target).pipe(res)
}).listen(port, '127.0.0.1')
