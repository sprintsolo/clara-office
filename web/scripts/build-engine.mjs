#!/usr/bin/env node
/** Builds ../engine and puts the module where the workers import it. */
import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { TARGET, TOOLCHAIN } from './engine-target.mjs'

const engine = fileURLToPath(new URL('../engine/', import.meta.url))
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
const target = process.env.CARGO_TARGET_DIR ?? `${engine}target`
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
  ],
  {
    stdio: 'inherit',
    env: { ...process.env, CARGO_TARGET_DIR: target },
  },
)
mkdirSync(`${engine}dist`, { recursive: true })
copyFileSync(`${target}/${TARGET}/release/xlsx_engine_wasm.wasm`, `${engine}dist/xlsx-engine.wasm`)
copyFileSync(`${target}/${TARGET}/release/image_codec_wasm.wasm`, `${engine}dist/image-codec.wasm`)
