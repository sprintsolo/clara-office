// Node's default heap limit is 2 GB on a machine with 8 GB of memory. Excel alone nearly fills it,
// so each editor is built in its own process with a higher limit.
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { writeNotices } from './notices.mjs'

const web = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const dist = join(web, 'dist')
const vite = join(
  dirname(createRequire(import.meta.url).resolve('vite/package.json')),
  'bin/vite.js',
)

const lists = mkdtempSync(join(tmpdir(), 'clara-office-'))
const sources = new Set()
rmSync(dist, { recursive: true, force: true })
for (const app of (process.env.WEB_APPS ?? 'docs,sheets,slides').split(',')) {
  const list = join(lists, `${app}.json`)
  const { status } = spawnSync(process.execPath, ['--max-old-space-size=4096', vite, 'build'], {
    cwd: web,
    stdio: 'inherit',
    env: { ...process.env, WEB_APP: app, WEB_SOURCE_LIST: list },
  })
  if (status !== 0) process.exit(status ?? 1)
  for (const file of JSON.parse(readFileSync(list, 'utf8'))) sources.add(file)
}
rmSync(lists, { recursive: true })

const { packages, engine, copied } = writeNotices([...sources], dist)
console.log(
  `notices: ${packages.length} npm packages, ${engine.length} Rust crates, ${copied.length} copied parts`,
)
