import { mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { stop as releaseBundler } from 'esbuild'
import type { TestProject } from 'vitest/node'
import { buildFiles, pack } from '../build.mjs'
import { findNode26 } from './node-26'

declare module 'vitest' {
  export interface ProvidedContext {
    library: { node: string; tarball: string; folder: string }
  }
}

export default async function packLibrary({ provide }: TestProject) {
  const node = findNode26()
  const folder = realpathSync(mkdtempSync(join(tmpdir(), 'clara-office-files-')))
  const built = join(folder, 'built')
  await buildFiles(built)
  await releaseBundler()
  const { file: tarball } = pack(built, folder)
  provide('library', { node, tarball, folder })
  return () => rmSync(folder, { recursive: true })
}
