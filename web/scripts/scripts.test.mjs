import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { COPIED, entriesFor } from './copied.mjs'
import { addedLines, problemsIn } from './public-text.mjs'
import { changelogSection, notes, releaseVersion } from './release.mjs'
import { matches, violations } from './upstream.mjs'

const config = {
  replaced: ['README.md'],
  removed: ['ee/**'],
  patched: { 'apps/sheets/src/main/a.ts': 'why' },
}
const marked = () => '// Modified by clara-office: why'

test('patterns: tree, direct children, one path', () => {
  assert.ok(matches('ee/a/b', 'ee/**'))
  assert.ok(matches('docs/a.md', 'docs/*') && !matches('docs/x/a.md', 'docs/*'))
  assert.ok(matches('NOTICE', '*') && !matches('apps/a', '*'))
})

test('declared changes pass', () => {
  const changes = [
    ['M', 'README.md'],
    ['D', 'ee/LICENSE'],
    ['A', 'web/runtime/a.ts'],
    ['A', 'docs/architecture.md'],
    ['M', 'apps/sheets/src/main/a.ts'],
  ]
  assert.deepEqual(violations(changes, config, marked), [])
})

test('an undeclared edit, addition or deletion of a GenOffice file fails', () => {
  const patched = ['M', 'apps/sheets/src/main/a.ts']
  for (const change of [
    ['M', 'apps/docs/src/main/docs-main.ts'],
    ['A', 'packages/ui/src/new.ts'],
    ['D', 'apps/pdf/package.json'],
    ['M', 'package.json'],
  ])
    assert.equal(violations([patched, change], config, marked).length, 1, change[1])
})

test('a patched file needs the mark, and a stale entry fails', () => {
  assert.match(violations([['M', 'apps/sheets/src/main/a.ts']], config, () => '')[0], /comment/)
  assert.match(violations([], config, marked)[0], /same as in GenOffice/)
})

test('private text is found, allowed text is not', () => {
  const home = ['/Us', 'ers/someone/x'].join('')
  const mail = ['someone', 'corp.dev'].join('@')
  assert.deepEqual(problemsIn('web/a.ts', `const p = '${home}'`), ['home directory path'])
  assert.deepEqual(problemsIn('web/a.ts', mail), ['e-mail address'])
  assert.deepEqual(problemsIn('web/a.ts', '1+a@users.noreply.github.com and a@example.com'), [])
  assert.deepEqual(problemsIn('web/a.ts', '// \ud55c\uae00'), ['not English'])
  assert.deepEqual(problemsIn('web/a.ts', "type('\ud55c\uae00')"), [])
  assert.deepEqual(problemsIn('web/a.py', "f'{m}\uc6d4', m * 3"), [])
  assert.deepEqual(problemsIn('web/a.ts', ' * \ud55c\uae00'), ['not English'])
  assert.deepEqual(problemsIn('docs/a.md', '\ud55c\uae00'), ['not English'])
})

test('added lines carry their file and number', () => {
  const diff =
    '--- a/x\n+++ b/x\n@@ -3,0 +4,2 @@\n+one\n+two\n--- a/y\n+++ /dev/null\n@@ -1 +0,0 @@\n-gone'
  assert.deepEqual(
    [...addedLines(diff)],
    [
      ['x', 4, 'one'],
      ['x', 5, 'two'],
    ],
  )
})

test('a release needs one version in the tag, the package and the changelog', () => {
  assert.deepEqual(releaseVersion('v1.2.0', '1.2.0'), { version: '1.2.0', section: '1.2.0' })
  assert.deepEqual(releaseVersion('', '0.0.0'), { version: '0.0.0', section: 'Unreleased' })
  assert.throws(() => releaseVersion('v1.2.1', '1.2.0'), /says 1\.2\.0/)
  assert.throws(() => releaseVersion('v0.15.259-beta;x', '0.15.259'), /not a version tag/)

  const changelog =
    '# Changelog\n\n## [Unreleased]\n\n## [1.2.0] - 2027-01-01\n\n- New.\n\n## [1.1.0]\n\n- Old.\n'
  assert.equal(changelogSection(changelog, '1.2.0'), '- New.')
  assert.throws(() => changelogSection(changelog, '2.0.0'), /no "## \[2\.0\.0\]"/)
})

test('release notes name GenOffice, link it, and give its version', () => {
  const text = notes({
    changes: '- New.',
    version: '1.2.0',
    base: 'a'.repeat(40),
    release: 'v9.9.9',
  })
  assert.match(text, /^- New\./)
  assert.match(text, /\[GenOffice\]\(https:\/\/github\.com\/genspark-ai\/genoffice\)/)
  assert.match(text, /`clara-office-1\.2\.0\.tgz`/)
  assert.match(text, /GenOffice v9\.9\.9 at commit \[`aaaaaaaaa`\]/)
})

const decoder = {
  name: 'decoder',
  license: 'MPL-2.0',
  files: ['packages/a/src/vendor/decoder/*', 'packages/b/src/decoder.ts'],
}
const sources = {
  NOTICE: 'packages/a/src/marks.tsx draws icons from another project',
  'packages/a/src/own.ts': '// reads the page\nexport {}',
  'packages/a/src/vendor/decoder/index.ts': 'export {}',
  'packages/a/src/marks.tsx': 'export {}',
  'packages/a/src/ported.ts': 'export {}\n// Ported from another project',
  'packages/a/src/words.txt': 'a list',
  'packages/a/src/other/code.ts': 'export {}',
}
const tree = {
  read: (path) => sources[path],
  list: (folder) => (folder === 'packages/a/src/other' ? ['LICENSE', 'code.ts'] : []),
}

test('a build of our own code needs no entry, and an entry is listed for the files that are in it', () => {
  assert.deepEqual(entriesFor(['packages/a/src/own.ts'], tree, [decoder]), [])
  const built = ['packages/a/src/own.ts', 'packages/a/src/vendor/decoder/index.ts']
  assert.deepEqual(entriesFor(built, tree, [decoder]), [
    { ...decoder, files: ['packages/a/src/vendor/decoder/*'] },
  ])
})

test('a package brings its own license, except for what is compiled into it', () => {
  assert.deepEqual(entriesFor(['node_modules/b/index.js'], tree, []), [])
  assert.throws(() => entriesFor(['node_modules/b/b.wasm'], tree, []), /b\.wasm: is data/)
})

test('a build with copied work that has no entry stops and names the file', () => {
  for (const [file, why] of [
    ['packages/a/src/vendor/decoder/index.ts', /folder for copied code/],
    ['packages/a/src/marks.tsx', /named in NOTICE/],
    ['packages/a/src/ported.ts', /line 2: .*Ported from another project/],
    ['packages/a/src/words.txt', /is data/],
    ['packages/a/src/other/code.ts', /license file next to it/],
  ])
    assert.throws(
      () => entriesFor(['packages/a/src/own.ts', file], tree, []),
      (error) => error.message.includes(file) && why.test(error.message),
      file,
    )
})

test('every entry names its license, its source and a license text that exists', () => {
  for (const { name, license, url, note, text } of COPIED) {
    assert.ok(license && /^https:/.test(url), name)
    assert.ok(
      text ? existsSync(fileURLToPath(new URL(`../../${text}`, import.meta.url))) : note,
      name,
    )
  }
})
