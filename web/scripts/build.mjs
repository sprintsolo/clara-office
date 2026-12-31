// Node's default heap limit is 2 GB on a machine with 8 GB of memory. Excel alone nearly fills it,
// so each editor is built in its own process with a higher limit.
import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { writeAgentTools } from './agent-tools.mjs'
import { checkRules } from './ci-jobs.mjs'
import { writeNotices } from './notices.mjs'

const web = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const dist = join(web, 'dist')
const require = createRequire(import.meta.url)
const vite = join(dirname(require.resolve('vite/package.json')), 'bin/vite.js')

const lists = mkdtempSync(join(tmpdir(), 'clara-office-'))
const sources = {}
rmSync(dist, { recursive: true, force: true })
for (const app of (process.env.WEB_APPS ?? 'docs,sheets,slides,pdf').split(',')) {
  const list = join(lists, `${app}.json`)
  const { status } = spawnSync(process.execPath, ['--max-old-space-size=4096', vite, 'build'], {
    cwd: web,
    stdio: 'inherit',
    env: { ...process.env, WEB_APP: app, WEB_SOURCE_LIST: list },
  })
  if (status !== 0) process.exit(status ?? 1)
  sources[app] = JSON.parse(readFileSync(list, 'utf8'))
}
rmSync(lists, { recursive: true })
writeFileSync(join(web, 'page-sources.json'), JSON.stringify(sources))
const inRepo = (file) => relative(resolve(web, '..'), file).replaceAll('\\', '/')
checkRules(Object.values(sources).flat().map(inRepo), ['browser'])

const embed = join(web, 'embed')
const typescript = join(dirname(require.resolve('typescript/package.json')), 'bin/tsc')
const { status } = spawnSync(process.execPath, [typescript, '-p', embed, '--outDir', dist], {
  stdio: 'inherit',
})
if (status !== 0) process.exit(status ?? 1)
copyFileSync(join(embed, 'embed-sites.json'), join(dist, 'embed-sites.json'))
await writeAgentTools(dist)

const { packages, engine, copied } = writeNotices([...new Set(Object.values(sources).flat())], dist)
console.log(
  `notices: ${packages.length} npm packages, ${engine.length} Rust crates, ${copied.length} copied parts`,
)
