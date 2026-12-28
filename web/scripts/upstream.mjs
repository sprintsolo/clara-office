#!/usr/bin/env node
/**
 * Keeps the boundary with GenOffice (docs/upstream.md).
 *
 *   upstream.mjs check   every GenOffice file we changed is declared in web/upstream.json
 *   upstream.mjs merge   merge origin/upstream, resolving the files we own
 */
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const MARK = 'Modified by clara-office'
/** Where files of ours may appear without a declaration. */
const OUR_PLACES = ['web/**', 'docs/*', '.github/**', '*']

const repo = fileURLToPath(new URL('../../', import.meta.url))
const configPath = join(repo, 'web/upstream.json')
const git = (...args) =>
  execFileSync('git', args, { cwd: repo, encoding: 'utf8', maxBuffer: 1 << 28 })
const paths = (...args) =>
  git(...args, '-z')
    .split('\0')
    .filter(Boolean)

/** `dir/**` is everything below, `dir/*` and `*` are direct children, anything else is one path. */
export function matches(path, pattern) {
  if (pattern.endsWith('**')) return path.startsWith(pattern.slice(0, -2))
  if (!pattern.endsWith('*')) return path === pattern
  const dir = pattern.slice(0, -1)
  return path.startsWith(dir) && !path.slice(dir.length).includes('/')
}
export const inAny = (path, patterns) => patterns.some((pattern) => matches(path, pattern))

/** @param changes [status, path] pairs against the base, status A, M or D */
export function violations(changes, config, read) {
  const found = []
  const changed = new Set(changes.map(([, path]) => path))
  for (const [status, path] of changes) {
    if (path in config.patched) {
      if (status !== 'D' && !read(path).includes(MARK)) found.push(`${path}: no "${MARK}" comment`)
    } else if (status === 'A' ? inAny(path, OUR_PLACES) : inAny(path, config.replaced)) {
      continue
    } else if (status === 'D' && inAny(path, config.removed)) {
      continue
    } else {
      const verb = { A: 'added to', M: 'changed in', D: 'deleted from' }[status]
      found.push(`${path}: ${verb} the GenOffice sources without an entry in web/upstream.json`)
    }
  }
  for (const path of Object.keys(config.patched)) {
    if (!changed.has(path)) found.push(`${path}: listed as patched but the same as in GenOffice`)
  }
  return found
}

function check() {
  const config = JSON.parse(readFileSync(configPath, 'utf8'))
  try {
    git('merge-base', '--is-ancestor', config.base, 'HEAD')
  } catch {
    throw new Error(`base ${config.base} is not in the history of HEAD`)
  }
  const fields = paths('diff', '--name-status', '--no-renames', config.base)
  const changes = []
  for (let i = 0; i < fields.length; i += 2) changes.push([fields[i], fields[i + 1]])
  const found = violations(changes, config, (path) => readFileSync(join(repo, path), 'utf8'))
  if (found.length) throw new Error(found.join('\n'))
  const patched = Object.keys(config.patched).length
  console.log(`upstream: OK (base ${config.base.slice(0, 9)}, ${patched} patched files)`)
}

function merge() {
  if (git('status', '--porcelain', '--untracked-files=no')) throw new Error('commit or stash first')
  const config = JSON.parse(readFileSync(configPath, 'utf8'))
  const target = git('rev-parse', 'origin/upstream').trim()
  try {
    git('merge', '--no-commit', '--no-ff', target)
  } catch {
    // conflicts: the ones in files we own are settled below
  }
  if (!existsSync(resolve(repo, git('rev-parse', '--git-path', 'MERGE_HEAD').trim()))) {
    return console.log('upstream: already up to date')
  }
  const ours = new Set(paths('ls-tree', '-r', '--name-only', 'HEAD'))
  const now = new Set(paths('ls-files'))
  for (const path of now) {
    if (inAny(path, config.removed)) git('rm', '-qf', '--ignore-unmatch', '--', path)
    else if (inAny(path, config.replaced) && !ours.has(path)) git('rm', '-qf', '--', path)
  }
  for (const path of ours) {
    if (inAny(path, config.replaced)) git('checkout', 'HEAD', '--', path)
  }
  writeFileSync(configPath, `${JSON.stringify({ ...config, base: target }, null, 2)}\n`)
  git('add', '--', 'web/upstream.json')
  const open = paths('diff', '--name-only', '--diff-filter=U')
  console.log(
    open.length
      ? `resolve, then commit:\n${[...new Set(open)].join('\n')}`
      : 'merged; set "release" in web/upstream.json, then commit',
  )
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const command = { check, merge }[process.argv[2]]
  try {
    if (!command) throw new Error('usage: upstream.mjs check|merge')
    command()
  } catch (error) {
    console.error(`upstream: ${error.message}`)
    process.exit(1)
  }
}
