import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { delimiter, dirname, join } from 'node:path'

const isRecent = (version: string) => Number.parseInt(version.replace(/^v/, '')) >= 26

function installedByNvm(): string[] {
  const versions = join(process.env.NVM_DIR ?? join(homedir(), '.nvm'), 'versions/node')
  if (!existsSync(versions)) return []
  return readdirSync(versions)
    .filter(isRecent)
    .sort((a, b) => b.localeCompare(a, 'en', { numeric: true }))
    .map((version) => join(versions, version, 'bin/node'))
}

export function findNode26(): string {
  const { CLARA_OFFICE_NODE_26: named } = process.env
  const found = (named ? [named] : [process.execPath, ...installedByNvm()]).find(
    (path) => existsSync(path) && isRecent(execFileSync(path, ['--version'], { encoding: 'utf8' })),
  )
  if (!found)
    throw new Error(
      'The tests of web/library run on Node.js 26 or later. Install it with `nvm install 26`, or give its path in CLARA_OFFICE_NODE_26.',
    )
  return found
}

export function install(node: string, tarball: string, project: string): void {
  writeFileSync(join(project, 'package.json'), '{ "private": true }\n')
  execFileSync('npm', ['install', '--offline', '--no-audit', '--no-fund', tarball], {
    cwd: project,
    env: { ...process.env, PATH: [dirname(node), process.env.PATH].join(delimiter) },
    stdio: ['ignore', 'ignore', 'inherit'],
  })
}
