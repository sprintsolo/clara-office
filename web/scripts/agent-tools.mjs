import { copyFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

const web = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const require = createRequire(import.meta.url)
const HEADER =
  '/** Generated from the tools of GenOffice (https://github.com/genspark-ai/genoffice). Apache-2.0. */\n'

/** The same definitions as the editors check a call against. */
async function agentTools() {
  const { outputFiles } = await build({
    entryPoints: [join(web, 'apps/agent-tools/definitions.ts')],
    bundle: true,
    platform: 'node',
    format: 'cjs',
    write: false,
    logLevel: 'warning',
    plugins: [
      {
        name: 'no-command-line',
        setup: ({ onResolve }) =>
          onResolve({ filter: /^\.\.\/headless-cli$/ }, () => ({
            path: join(web, 'runtime/stub/headless-cli.ts'),
          })),
      },
    ],
  })
  const module = { exports: {} }
  new Function('module', 'exports', 'require', outputFiles[0].text)(module, module.exports, require)
  return module.exports.agentTools
}

export async function writeAgentTools(dist) {
  const tools = JSON.stringify(await agentTools(), null, 2)
  writeFileSync(join(dist, 'agent-tools.js'), `${HEADER}export const agentTools = ${tools}\n`)
  copyFileSync(join(web, 'embed/agent-tools.d.ts'), join(dist, 'agent-tools.d.ts'))
}
