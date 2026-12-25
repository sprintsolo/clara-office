import { createServer } from 'node:http'
import { readFileSync, statSync } from 'node:fs'
import { basename, extname, join } from 'node:path'
import type { AddressInfo } from 'node:net'
import { gzipSync } from 'node:zlib'
import { setTimeout as sleep } from 'node:timers/promises'

const TYPES: Record<string, string> = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.wasm': 'application/wasm',
  '.woff2': 'font/woff2',
}
const ALREADY_COMPRESSED = new Set(['.woff2', '.png', '.jpg', '.docx', '.gz'])
const CHUNK = 16 * 1024

/** One line that all requests share, as they share a household's connection. */
export interface Line {
  megabitsPerSecond: number
}

export interface Served {
  origin: string
  document: string
  bytesSent(): number
  close(): void
}

const compressed = new Map<string, Buffer>()
function gzipped(path: string): Buffer {
  const key = `${path} ${statSync(path).mtimeMs}`
  const known = compressed.get(key) ?? gzipSync(readFileSync(path))
  compressed.set(key, known)
  return known
}

/** Serves the built pages and one document. Over a `line` it compresses as a public server does. */
export async function serve(dist: string, file: string, line?: Line): Promise<Served> {
  const document = `/documents/${encodeURIComponent(basename(file))}`
  let sent = 0
  let lineIsFreeAt = 0
  const server = createServer(async (request, response) => {
    const { pathname } = new URL(request.url!, 'http://localhost')
    const path = pathname === document ? file : join(dist, decodeURIComponent(pathname))
    if (!statSync(path, { throwIfNoEntry: false })?.isFile()) {
      response.writeHead(404).end()
      return
    }
    const compress = line && !ALREADY_COMPRESSED.has(extname(path))
    const body = compress ? gzipped(path) : readFileSync(path)
    sent += body.length
    response.writeHead(200, {
      'Content-Type': TYPES[extname(path)] ?? 'application/octet-stream',
      'Content-Length': body.length,
      ...(compress ? { 'Content-Encoding': 'gzip' } : {}),
    })
    if (!line) {
      response.end(body)
      return
    }
    for (let at = 0; at < body.length; at += CHUNK) {
      const chunk = body.subarray(at, at + CHUNK)
      const now = performance.now()
      lineIsFreeAt =
        Math.max(lineIsFreeAt, now) + (chunk.length * 8) / (line.megabitsPerSecond * 1000)
      if (lineIsFreeAt > now + 1) await sleep(lineIsFreeAt - now)
      response.write(chunk)
    }
    response.end()
  }).listen(0)
  await new Promise((ready) => server.once('listening', ready))
  return {
    origin: `http://localhost:${(server.address() as AddressInfo).port}`,
    document,
    bytesSent: () => sent,
    close: () => {
      server.closeAllConnections()
      server.close()
    },
  }
}
