#!/usr/bin/env node
/** Builds ../engine and puts the module where the workers import it. */
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { TARGET, TOOLCHAIN } from './engine-target.mjs'

const engine = fileURLToPath(new URL('../engine/', import.meta.url))
const repo = fileURLToPath(new URL('../../', import.meta.url))
// A no-op when it is already installed.
execFileSync(
  'rustup',
  [
    'toolchain',
    'install',
    TOOLCHAIN,
    '--profile=minimal',
    `--target=${TARGET}`,
    '--no-self-update',
  ],
  { stdio: 'inherit' },
)
const { env } = process
const target = resolve(env.CARGO_TARGET_DIR ?? `${engine}target`)
const ofThisComputer = [
  [resolve(env.CARGO_HOME ?? join(homedir(), '.cargo')), '/cargo'],
  [repo, '/clara-office/'],
  [target, '/target'],
]
const withoutPaths = ofThisComputer.map(([path, name]) => `--remap-path-prefix=${path}=${name}`)
const given = env.CARGO_ENCODED_RUSTFLAGS?.split('\x1f') ?? env.RUSTFLAGS?.split(' ')
// Cargo adds up the flags of its configuration files, and reads none of them when a variable is set.
const [variable, option] = given
  ? [{ CARGO_ENCODED_RUSTFLAGS: [...given.filter(Boolean), ...withoutPaths].join('\x1f') }, []]
  : [{}, ['--config', `build.rustflags=${JSON.stringify(withoutPaths)}`]]
execFileSync(
  'cargo',
  [
    `+${TOOLCHAIN}`,
    'build',
    '--release',
    '--locked',
    '--workspace',
    '--target',
    TARGET,
    '--manifest-path',
    `${engine}Cargo.toml`,
    ...option,
  ],
  {
    stdio: 'inherit',
    env: { ...env, CARGO_TARGET_DIR: target, ...variable },
  },
)
mkdirSync(`${engine}dist`, { recursive: true })
for (const [built, name] of [
  ['xlsx_engine_wasm', 'xlsx-engine'],
  ['image_codec_wasm', 'image-codec'],
]) {
  const module = readFileSync(`${target}/${TARGET}/release/${built}.wasm`)
  const [left] = ofThisComputer.find(([path]) => module.includes(path)) ?? []
  if (left) throw new Error(`${name}.wasm names a folder of this computer: ${left}`)
  writeFileSync(`${engine}dist/${name}.wasm`, module)
}
