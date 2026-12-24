#!/usr/bin/env node
/**
 * Scans the lines this project added to GenOffice for text that must not be public: home
 * directory paths and e-mail addresses. It also keeps the documents and comments in English.
 */
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const HOME =
  /(?:\/Users\/|\/home\/|[A-Z]:\\Users\\)(?!runner\b|\.app\b|Documents\b|Downloads\b)[\w.-]+/
const EMAIL =
  /[\w.+-]+@(?!(?:users\.noreply\.github\.com|example\.(?:com|org|invalid))\b)[\w-]+\.[a-z][\w.-]+/i
const HANGUL = /[\u1100-\u11ff\u3130-\u318f\uac00-\ud7af]/
const COMMENT = /(?:^|\s)\/\/|^\s*\/?\*|(?:^|\s)#\s/

export function problemsIn(file, line) {
  const found = []
  if (HOME.test(line)) found.push('home directory path')
  if (EMAIL.test(line)) found.push('e-mail address')
  const prose = /\.(?:md|ya?ml)$/.test(file) || COMMENT.test(line)
  if (HANGUL.test(line) && prose && !/^README(?:\.ko)?\.md$/.test(file)) found.push('not English')
  return found
}

/** Yields [file, line number, text] for every line a unified diff with no context adds. */
export function* addedLines(diff) {
  let file = null
  let number = 0
  for (const line of diff.split('\n')) {
    if (line.startsWith('+++ ')) file = line.startsWith('+++ b/') ? line.slice(6) : null
    else if (line.startsWith('@@')) number = Number(/\+(\d+)/.exec(line)[1])
    else if (line.startsWith('+') && file) yield [file, number++, line.slice(1)]
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const repo = fileURLToPath(new URL('../../', import.meta.url))
  const { base } = JSON.parse(readFileSync(`${repo}web/upstream.json`, 'utf8'))
  const diff = execFileSync(
    'git',
    [
      '-c',
      'core.quotePath=false',
      'diff',
      '--no-color',
      '--no-ext-diff',
      '-U0',
      base,
      '--',
      '.',
      ':!*lock*',
    ],
    { cwd: repo, encoding: 'utf8', maxBuffer: 1 << 28 },
  )
  const found = []
  for (const [file, number, text] of addedLines(diff))
    for (const problem of problemsIn(file, text)) found.push(`${file}:${number}: ${problem}`)
  if (found.length) {
    console.error(found.join('\n'))
    process.exit(1)
  }
  console.log('public-text: OK')
}
