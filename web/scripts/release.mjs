/**
 * Packages ../dist for a release: an archive, its checksum, and the release notes.
 * `release.mjs v1.2.3` checks that the tag, web/package.json and CHANGELOG.md agree.
 * Without a tag it packages the unreleased state.
 */
import { createHash } from 'node:crypto'
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { zipSync } from 'fflate'
import { RUST_LIBRARY } from './copied.mjs'

const repo = resolve(fileURLToPath(import.meta.url), '../../..')
const REQUIRED = ['LICENSE', 'NOTICE', 'MODIFICATIONS.md', 'THIRD-PARTY-NOTICES.txt', RUST_LIBRARY]

/** The text under one `## [name]` heading of a changelog. */
export function changelogSection(changelog, name) {
  const sections = changelog.split(/^## /m).slice(1)
  const found = sections.find((section) => section.startsWith(`[${name}]`))
  if (!found) throw new Error(`CHANGELOG.md has no "## [${name}]" section`)
  return found.slice(found.indexOf('\n') + 1).trim()
}

export function releaseVersion(tag, packageVersion) {
  if (!tag) return { version: packageVersion, section: 'Unreleased' }
  if (!/^v\d+\.\d+\.\d+(-[\w.]+)?$/.test(tag)) throw new Error(`"${tag}" is not a version tag`)
  const version = tag.slice(1)
  if (version !== packageVersion)
    throw new Error(`the tag says ${version} and web/package.json says ${packageVersion}`)
  return { version, section: version }
}

export const notes = ({ changes, base, release }) => `${changes}

## About this release

clara-office is a web port of [GenOffice](https://github.com/genspark-ai/genoffice), the open-source office suite by Genspark (Mainfunc, Inc.). It is an independent project and is not affiliated with or endorsed by Genspark.

This release is based on GenOffice ${release} at commit [\`${base.slice(0, 9)}\`](https://github.com/genspark-ai/genoffice/commit/${base}). MODIFICATIONS.md in the archive says what was changed, and THIRD-PARTY-NOTICES.txt lists the licenses of everything it contains.

The archive holds static files. Serve them from any web server, and check the download with \`sha256sum -c SHA256SUMS.txt\`.
`

function main(tag) {
  const read = (path) => readFileSync(join(repo, path), 'utf8')
  const { version, section } = releaseVersion(tag, JSON.parse(read('web/package.json')).version)
  const changes = changelogSection(read('CHANGELOG.md'), section)
  const { base, release } = JSON.parse(read('web/upstream.json'))

  const dist = join(repo, 'web/dist')
  const files = readdirSync(dist, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(dist, join(entry.parentPath, entry.name)))
    .sort()
  for (const name of REQUIRED)
    if (!files.includes(name)) throw new Error(`web/dist has no ${name}; run npm run build`)

  const folder = `clara-office-${version}`
  const archive = zipSync(
    Object.fromEntries(
      files.map((name) => [
        `${folder}/${name.replaceAll('\\', '/')}`,
        [readFileSync(join(dist, name)), { mtime: '2020-01-01T00:00:00Z' }],
      ]),
    ),
  )
  const out = join(repo, 'web/release')
  rmSync(out, { recursive: true, force: true })
  mkdirSync(out)
  writeFileSync(join(out, `${folder}.zip`), archive)
  const digest = createHash('sha256').update(archive).digest('hex')
  writeFileSync(join(out, 'SHA256SUMS.txt'), `${digest}  ${folder}.zip\n`)
  writeFileSync(join(out, 'notes.md'), notes({ changes, base, release }))
  console.log(`${folder}.zip: ${files.length} files, ${(archive.length / 1e6).toFixed(1)} MB`)
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main(process.argv[2])
