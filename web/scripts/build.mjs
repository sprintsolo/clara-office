// Node's default heap limit is 2 GB on a machine with 8 GB of memory. Excel alone nearly fills it,
// so each editor is built in its own process with a higher limit.
import { spawnSync } from 'node:child_process'
import { rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const web = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const vite = join(
  dirname(createRequire(import.meta.url).resolve('vite/package.json')),
  'bin/vite.js',
)

rmSync(join(web, 'dist'), { recursive: true, force: true })
for (const app of (process.env.WEB_APPS ?? 'sheets,slides').split(',')) {
  const { status } = spawnSync(process.execPath, ['--max-old-space-size=4096', vite, 'build'], {
    cwd: web,
    stdio: 'inherit',
    env: { ...process.env, WEB_APP: app },
  })
  if (status !== 0) process.exit(status ?? 1)
}
