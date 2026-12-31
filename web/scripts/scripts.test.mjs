import assert from 'node:assert/strict'
import { rootCertificates } from 'node:tls'
import { X509Certificate } from 'node:crypto'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { checkRules, COMMAND_SPECS, jobsFor } from './ci-jobs.mjs'
import { COPIED, entriesFor } from './copied.mjs'
import { addedLines, problemsIn } from './public-text.mjs'
import { changelogSection, notes, releaseVersion } from './release.mjs'
import { rootsForPeople } from './trusted-roots.mjs'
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
  const about = { changes: '- New.', version: '1.2.0', base: 'a'.repeat(40), release: 'v9.9.9' }
  const text = notes({ ...about, hasLibrary: true })
  assert.match(text, /^- New\./)
  assert.match(text, /\[GenOffice\]\(https:\/\/github\.com\/genspark-ai\/genoffice\)/)
  assert.match(text, /`clara-office-1\.2\.0\.tgz`/)
  assert.match(
    text,
    /\n\| `clara-office-files-1\.2\.0\.tgz` .*\n\| `clara-office-render-1\.2\.0\.tgz` .*\n\n/,
  )
  assert.doesNotMatch(notes({ ...about, hasLibrary: false }), /clara-office-files/)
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

const isInPackage = (file) => file.startsWith('node_modules/')

test('every entry names its license, its source and a license text that exists here or in a package', () => {
  for (const { name, license, url, note, text } of COPIED) {
    assert.ok(license && /^https:/.test(url), name)
    assert.ok(text || note, name)
    for (const file of [text ?? []].flat().filter((file) => !isInPackage(file)))
      assert.ok(existsSync(fileURLToPath(new URL(`../../${file}`, import.meta.url))), file)
  }
})

const jobs = (...files) => {
  const { web, 'web-browser': browser, 'cli-windows': windows, genoffice } = jobsFor(files)
  const tests = browser && (browser.length > 1 ? 'all' : 'command specs')
  return { web, browser: tests, windows, genoffice }
}
const NOTHING = { web: false, browser: false, windows: false, genoffice: false }
const EVERYTHING = { web: true, browser: 'all', windows: true, genoffice: true }

test('a change runs the CI jobs that can notice it', () => {
  for (const [file, expected] of [
    ['docs/architecture.md', {}],
    ['.github/workflows/release.yml', {}],
    ['CHANGELOG.md', { web: true }],
    ['web/tests/fs.test.ts', { web: true }],
    ['web/tests/cli-windows.test.ts', { web: true }],
    ['web/tests/mcp.test.ts', { web: true, windows: true }],
    ['web/scripts/windows-cli-check.mjs', { web: true, windows: true }],
    ['README.ko.md', { web: true, browser: 'command specs' }],
    ['web/cli/main.ts', { web: true, browser: 'command specs', windows: true }],
    ['packages/cli/src/cli.ts', { ...EVERYTHING, browser: 'command specs' }],
    ['web/tests/browser/docs.spec.ts', { web: true, browser: 'all' }],
    ['web/runtime/node/fs.ts', { ...EVERYTHING, genoffice: false }],
    ['web/package-lock.json', { ...EVERYTHING, genoffice: false }],
  ])
    assert.deepEqual(jobs(file), { ...NOTHING, ...expected }, file)
})

test('shared code, the CI itself and a file that no rule names run every job', () => {
  for (const file of [
    'apps/markdown/src/renderer/editor/ops.ts',
    'packages/ui/src/tokens.css',
    'packages/ui/README.md',
    'package-lock.json',
    '.github/workflows/ci.yml',
    '.github/actions/build-web/action.yml',
    'web/scripts/ci-jobs.mjs',
    'a-new-folder/file',
  ])
    assert.deepEqual(jobs(file), EVERYTHING, file)
  assert.deepEqual(jobsFor(null), jobsFor(['a-new-folder/file']))
})

test('the browser shards leave no test out', () => {
  const shards = Map.groupBy(
    jobsFor(null)['web-browser'].map(({ tests }) => tests.split(' --shard=')),
    ([tests]) => tests,
  )
  assert.deepEqual([...shards.keys()], ['--grep=@slow', '--grep-invert=@slow'])
  for (const [tests, group] of shards)
    assert.deepEqual(
      group.map(([, shard]) => shard),
      group.map((_, i) => `${i + 1}/${group.length}`),
      tests,
    )
})

test('a change of several files runs what each of them needs', () => {
  assert.deepEqual(jobs('docs/a.md', 'web/tests/fs.test.ts'), { ...NOTHING, web: true })
  assert.deepEqual(jobs('web/cli/main.ts', 'web/runtime/fs-tree.ts'), {
    ...EVERYTHING,
    genoffice: false,
  })
  assert.deepEqual(jobs(), NOTHING)
})

test('a change of a test that the Windows job names runs that job', () => {
  const workflow = readFileSync(new URL('../../.github/workflows/ci.yml', import.meta.url), 'utf8')
  const job = workflow.slice(
    workflow.indexOf('\n  cli-windows:'),
    workflow.indexOf('\n  genoffice:'),
  )
  const named = job.match(/(?:web\/scripts|tests)\/[\w-]+\.(?:test\.ts|mjs)/g)
  assert.equal(named.length, 4)
  for (const file of named)
    assert.ok(jobs(file.startsWith('web/') ? file : `web/${file}`).windows, file)
})

test('a build stops at a file whose change would not run its tests', () => {
  checkRules(['web/runtime/fs-tree.ts', 'node_modules/a/index.js'], ['browser'])
  assert.throws(() => checkRules(['web/cli/text.mjs'], ['browser']), /web\/cli\/text\.mjs/)
})

test('the command specs are the browser tests that reach the command line, the package or the demo', () => {
  const folder = new URL('../tests/browser/', import.meta.url)
  const read = (name) => readFileSync(new URL(name, folder), 'utf8')
  const reaches = (name, seen = new Set()) => {
    if (seen.has(name)) return false
    seen.add(name)
    const code = read(name)
    if (/\.\.\/(?:cli|demo|examples|scripts)\/|\bREADME\b/.test(code)) return true
    return [...code.matchAll(/from '\.\/([\w-]+)'/g)].some(([, next]) =>
      reaches(`${next}.ts`, seen),
    )
  }
  const specs = readdirSync(folder).filter((name) => name.endsWith('.spec.ts'))
  assert.deepEqual(specs.filter((name) => reaches(name)).sort(), [...COMMAND_SPECS].sort())
})

test('only the roots that Mozilla trusts for e-mail, and did not give an end, are taken', () => {
  const octal = (text) =>
    `MULTILINE_OCTAL\n${Array.from(Buffer.from(text, 'latin1'), (byte) => `\\${byte.toString(8).padStart(3, '0')}`).join('')}\nEND\n`
  const root = (
    name,
    index,
    {
      email = 'CKT_NSS_TRUSTED_DELEGATOR',
      end = 'CKA_NSS_EMAIL_DISTRUST_AFTER CK_BBOOL CK_FALSE\n',
    },
  ) => {
    const der = Buffer.from(rootCertificates[index].replace(/-----.*?-----/g, ''), 'base64')
    const identity = `CKA_ISSUER ${octal('issuer')}CKA_SERIAL_NUMBER ${octal(name)}`
    return `CKA_CLASS CK_OBJECT_CLASS CKO_CERTIFICATE
CKA_LABEL UTF8 "${name}"
${identity}CKA_VALUE ${octal(der.toString('latin1'))}${end}CKA_CLASS CK_OBJECT_CLASS CKO_NSS_TRUST
${identity}CKA_TRUST_SERVER_AUTH CK_TRUST CKT_NSS_TRUSTED_DELEGATOR
CKA_TRUST_EMAIL_PROTECTION CK_TRUST ${email}
`
  }
  const list = [
    root('People', 0, {}),
    root('Web sites', 1, { email: 'CKT_NSS_MUST_VERIFY_TRUST' }),
    root('Ended', 2, { end: `CKA_NSS_EMAIL_DISTRUST_AFTER ${octal('260101000000Z')}` }),
    root('People, without a word about an end', 3, { end: '' }),
  ].join('')
  const named = (name, index) => ({
    name,
    fingerprint: new X509Certificate(rootCertificates[index]).fingerprint256,
  })
  assert.deepEqual(
    rootsForPeople(list).sort((a, b) => a.name.length - b.name.length),
    [named('People', 0), named('People, without a word about an end', 3)],
  )
})
