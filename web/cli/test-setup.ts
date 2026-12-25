import { rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { bundleCli } from '../scripts/build-cli.mjs'

export const bundle = join(tmpdir(), `clara-office-cli-${process.pid}`)

export default async function setup() {
  await bundleCli(bundle)
  return () => rmSync(bundle, { recursive: true })
}
