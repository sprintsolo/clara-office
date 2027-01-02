/**
 * Packages a build for a release: the editors, the npm package, the demo and the packages for Node.js programs, their
 * checksums, and the release notes.
 * `release.mjs v1.2.3` checks that the tag, web/package.json and CHANGELOG.md agree.
 * Without a tag it packages the unreleased state, and leaves out the packages for Node.js programs when they are not built.
 */
import { createHash } from 'node:crypto'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { basename, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { RUST_LIBRARY } from './copied.mjs'
import { makeDemo } from './demo.mjs'
import { makePackage } from './package.mjs'

const repo = resolve(fileURLToPath(import.meta.url), '../../..')
const NOTICES = ['LICENSE', 'NOTICE', 'MODIFICATIONS.md', 'THIRD-PARTY-NOTICES.txt', RUST_LIBRARY]
const REQUIRED = {
  'web/dist': [
    ...NOTICES,
    'docs.html',
    'sheets.html',
    'slides.html',
    'pdf.html',
    'embed.js',
    'agent-tools.js',
  ],
  'web/cli/dist': [...NOTICES, 'clara-office.cjs'],
}
const LIBRARY = {
  'web/library/files/dist': 'clara-office-files',
  'web/library/render/dist': 'clara-office-render',
}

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

const libraryRows = (
  version,
) => `| \`clara-office-files-${version}.tgz\` | The npm package for Node.js programs that reads, edits and joins Word, Excel, PowerPoint and PDF files |
| \`clara-office-render-${version}.tgz\` | The npm package for Node.js programs that makes PDFs and pictures of them, with a Chromium on the server, and pictures of PDFs without one |
`

export const notes = ({ changes, version, base, release, hasLibrary }) => `${changes}

## About this release

clara-office is a web port of [GenOffice](https://github.com/genspark-ai/genoffice), the open-source office suite by Genspark (Mainfunc, Inc.). It is an independent project and is not affiliated with or endorsed by Genspark.

This release is based on GenOffice ${release} at commit [\`${base.slice(0, 9)}\`](https://github.com/genspark-ai/genoffice/commit/${base}). MODIFICATIONS.md in the archive says what was changed, and THIRD-PARTY-NOTICES.txt lists the licenses of everything it contains.

| File | What it is |
| --- | --- |
| \`clara-office-${version}.tgz\` | The npm package: the Word, Excel, PowerPoint and PDF editors, the function that embeds them, and the command line |
| \`clara-office-editors-${version}.zip\` | The editors alone, as static files for any web server |
| \`clara-office-demo-${version}.zip\` | The demo, as static files for any web server |
${hasLibrary ? libraryRows(version) : ''}
Check a download with \`sha256sum --ignore-missing -c SHA256SUMS.txt\`.
`

async function zipFolder(from, name, out) {
  const { zipSync } = await import('fflate')
  const files = readdirSync(from, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(from, join(entry.parentPath, entry.name)))
    .sort()
  const entry = (file) => [
    `${name}/${file.replaceAll('\\', '/')}`,
    [readFileSync(join(from, file)), { mtime: '2020-01-01T00:00:00Z' }],
  ]
  writeFileSync(join(out, `${name}.zip`), zipSync(Object.fromEntries(files.map(entry))))
}

async function main(tag) {
  const read = (path) => readFileSync(join(repo, path), 'utf8')
  const { version, section } = releaseVersion(tag, JSON.parse(read('web/package.json')).version)
  const changes = changelogSection(read('CHANGELOG.md'), section)
  const { base, release } = JSON.parse(read('web/upstream.json'))

  const dist = join(repo, 'web/dist')
  for (const [folder, names] of Object.entries(REQUIRED))
    for (const name of names)
      if (!existsSync(join(repo, folder, name)))
        throw new Error(`${folder} has no ${name}; run npm run build`)
  const library = Object.entries(LIBRARY).map(([folder, name]) =>
    join(repo, folder, `${name}-${version}.tgz`),
  )
  const hasLibrary = library.every((path) => existsSync(path))
  if (tag && !hasLibrary) throw new Error('the library is not built; run npm run build:library')

  const out = join(repo, 'web/release')
  rmSync(out, { recursive: true, force: true })
  mkdirSync(out)
  const { filename, unpackedSize } = makePackage(out)
  if (hasLibrary) for (const path of library) copyFileSync(path, join(out, basename(path)))
  const demo = join(repo, 'web/demo/dist')
  await makeDemo(demo)
  await zipFolder(dist, `clara-office-editors-${version}`, out)
  await zipFolder(demo, `clara-office-demo-${version}`, out)
  const megabytes = (bytes) => `${(bytes / 1e6).toFixed(1)} MB`
  const sums = readdirSync(out).map((name) => {
    const bytes = readFileSync(join(out, name))
    console.log(`${name}: ${megabytes(bytes.length)}`)
    return `${createHash('sha256').update(bytes).digest('hex')}  ${name}\n`
  })
  console.log(`${filename} installed: ${megabytes(unpackedSize)}`)
  writeFileSync(join(out, 'SHA256SUMS.txt'), sums.join(''))
  writeFileSync(join(out, 'notes.md'), notes({ changes, version, base, release, hasLibrary }))
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main(process.argv[2])
