/**
 * Decides which jobs of .github/workflows/ci.yml a pull request needs, from the files it changes.
 * The first rule that names a file decides. A file that no rule names needs every job: a forgotten file costs time and hides nothing.
 */
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

/** Playwright gives each shard the same number of tests, however long they take, so the slow ones have shards of their own. */
const BROWSER_SHARDS = [
  ...shardsOf(4, 'slow', '--grep=@slow'),
  ...shardsOf(4, 'other', '--grep-invert=@slow'),
]
export const COMMAND_SPECS = [
  'agent-connection',
  'agent-connection-pdf',
  'agent-dialog',
  'agent-files',
  'agent-replaced-document',
  'agent-sign',
  'demo',
  'example-agent',
  'readme',
].map((name) => `${name}.spec.ts`)

const OURS = ['web', 'command specs', 'browser', 'windows']
const EVERYTHING = [...OURS, 'genoffice']

const RULES = [
  [/^\.github\/(?:workflows\/ci\.yml$|actions\/)|^web\/scripts\/ci-jobs\.mjs$/, EVERYTHING],
  [/^(?:docs|\.github)\//, []],
  [/^(?:CLAUDE|CODE_OF_CONDUCT|CONTRIBUTING|PRIVACY|SECURITY)\.md$/, []],
  [/^(?:CHANGELOG|MODIFICATIONS)\.md$/, ['web']],
  [/^README(?:\.ko)?\.md$|^web\/(?:demo|examples)\//, ['web', 'command specs']],
  [/^web\/tests\/(?:cli|connect|mcp)\.test\.ts$/, ['web', 'windows']],
  [/^web\/tests\/cli-package(?:-setup)?\.ts$/, ['web', 'windows']],
  [/^web\/scripts\/windows-cli-check\.mjs$/, ['web', 'windows']],
  [/^web\/tests\/(?:[^/]+\.test\.ts$|compare\/|upstream\/)/, ['web']],
  [/^web\/tests\/(?:as-on-windows\.cjs|korean-mistakes\.ts)$/, ['web']],
  [/^web\/scripts\/[^/]+\.test\.mjs$/, ['web']],
  [/^web\/tests\/browser\//, ['web', 'browser']],
  [/^web\/(?:cli\/|scripts\/build-cli\.mjs$)/, ['web', 'command specs', 'windows']],
  [/^packages\/cli\//, ['web', 'command specs', 'windows', 'genoffice']],
  [/^(?:web\/|NOTICE$)/, OURS],
]

export const needsOf = (file) => RULES.find(([pattern]) => pattern.test(file))?.[1] ?? EVERYTHING

function shardsOf(count, name, tests) {
  return Array.from({ length: count }, (_, i) => `${i + 1}/${count}`).map((shard) => ({
    name: `${name} ${shard}`,
    tests: `${tests} --shard=${shard}`,
  }))
}

export function checkRules(files, needs) {
  for (const file of files)
    for (const need of needs)
      if (!needsOf(file).includes(need))
        throw new Error(
          `${file} is in this build, but a change of it does not run "${need}": change the rules in web/scripts/ci-jobs.mjs`,
        )
}

/** @param files the changed files, or nothing to run every job */
export function jobsFor(files) {
  const needs = new Set(files ? files.flatMap(needsOf) : EVERYTHING)
  const browser = needs.has('browser')
    ? BROWSER_SHARDS
    : needs.has('command specs') && [{ name: 'command line', tests: COMMAND_SPECS.join(' ') }]
  return {
    web: needs.has('web'),
    'web-browser': browser,
    'cli-windows': needs.has('windows'),
    genoffice: needs.has('genoffice'),
  }
}

const changedFilesOfMergeCommit = () =>
  execFileSync('git', ['diff', '--name-only', '--no-renames', '-z', 'HEAD^1', 'HEAD'], {
    encoding: 'utf8',
    maxBuffer: 1 << 28,
  })
    .split('\0')
    .filter(Boolean)

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const jobs = jobsFor(
    process.env.GITHUB_EVENT_NAME === 'pull_request' ? changedFilesOfMergeCommit() : null,
  )
  for (const [job, value] of Object.entries(jobs)) console.log(`${job}=${JSON.stringify(value)}`)
}
