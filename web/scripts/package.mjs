/** Puts the editors, the embedding function and the command line into one npm package. */
import { execSync } from 'node:child_process'
import {
  constants,
  copyFileSync,
  cpSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const repo = resolve(fileURLToPath(import.meta.url), '../../..')

const manifest = ({ version, license, description }) => ({
  name: 'clara-office',
  version,
  description,
  keywords: ['docx', 'xlsx', 'pptx', 'office', 'editor', 'genoffice', 'mcp'],
  license,
  repository: 'github:sprintsolo/clara-office',
  type: 'module',
  bin: { 'clara-office': 'cli/clara-office.cjs' },
  exports: {
    '.': { types: './editors/embed.d.ts', default: './editors/embed.js' },
    './agent-tools': { types: './editors/agent-tools.d.ts', default: './editors/agent-tools.js' },
    './editors/*': './editors/*',
    './package.json': './package.json',
  },
  engines: { node: '>=22.12.0' },
})

/** @returns what `npm pack` says about the archive: its name, its size, and its size once installed */
export function makePackage(out) {
  const folder = mkdtempSync(join(tmpdir(), 'clara-office-package-'))
  const copy = (from, to) =>
    cpSync(join(repo, from), join(folder, to), {
      recursive: true,
      mode: constants.COPYFILE_FICLONE,
    })
  try {
    copy('web/dist', 'editors')
    copy('web/cli/dist', 'cli')
    for (const name of ['README.md', 'LICENSE', 'NOTICE', 'MODIFICATIONS.md'])
      copyFileSync(join(repo, name), join(folder, name))
    const about = JSON.parse(readFileSync(join(repo, 'web/package.json'), 'utf8'))
    writeFileSync(join(folder, 'package.json'), `${JSON.stringify(manifest(about), null, 2)}\n`)
    const answer = execSync(`npm pack --json --ignore-scripts --pack-destination "${out}"`, {
      cwd: folder,
      encoding: 'utf8',
    })
    // npm 12 prints an object with the name of the package as the key, and older versions a list.
    const [{ filename, size, unpackedSize }] = Object.values(JSON.parse(answer))
    return { filename, size, unpackedSize }
  } finally {
    rmSync(folder, { recursive: true })
  }
}
