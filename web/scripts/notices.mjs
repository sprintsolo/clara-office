/** Puts the licenses of everything a web build ships next to it. */
import { execFileSync } from 'node:child_process'
import { copyFileSync, existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { TARGET, TOOLCHAIN } from './engine-target.mjs'

const web = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const repo = resolve(web, '..')
const PERMISSIVE =
  /\b(0BSD|Apache-2\.0|BlueOak-1\.0\.0|BSD-[23]-Clause|CC0-1\.0|ISC|MIT|MPL-2\.0|OFL-1\.1|Unicode-3\.0|Unlicense|Zlib)\b/

// These publish a license file and leave the field in package.json empty.
const VERIFIED = { '@univerjs/telemetry': 'Apache-2.0' }

const line = (mark) => mark.repeat(72)
const heading = (title) => `\n${line('=')}\n${title}\n${line('=')}\n`

const LICENSE_FILE = /^(licen[cs]e|copying|notice|unlicense)([.-].*)?$/i
const licenseText = (directory) =>
  readdirSync(directory, { withFileTypes: true })
    .filter((file) => file.isFile() && LICENSE_FILE.test(file.name))
    .map((file) => readFileSync(join(directory, file.name), 'utf8').trim())
    .filter((text, index, all) => text && all.indexOf(text) === index)
    .join('\n\n')

/** Components that share a text are listed together above it. */
function entries(components) {
  const groups = new Map()
  for (const component of components) {
    const text = component.text || `No license file is published. See ${component.url}`
    groups.set(text, [...(groups.get(text) ?? []), component])
  }
  return [...groups].map(([text, group]) => {
    const names = group.map(({ name, version, license }) => `${name} ${version} (${license})`)
    return `\n${line('-')}\n${names.join('\n')}\n${line('-')}\n${text}\n`
  })
}

function checked(component) {
  if (!PERMISSIVE.test(component.license))
    throw new Error(
      `${component.name}: the license "${component.license}" is not on the permissive list`,
    )
  return component
}

function npmPackage(directory) {
  const { name, version, license, repository, homepage } = JSON.parse(
    readFileSync(join(directory, 'package.json'), 'utf8'),
  )
  return checked({
    name,
    version,
    license: license ?? VERIFIED[name] ?? 'unknown',
    url: homepage ?? repository?.url ?? `https://www.npmjs.com/package/${name}`,
    text: licenseText(directory),
  })
}

function crates() {
  const { packages, resolve: graph } = JSON.parse(
    execFileSync(
      'cargo',
      [
        ['metadata', '--format-version', '1', '--locked', '--filter-platform', TARGET],
        ['--manifest-path', join(web, 'engine/Cargo.toml')],
      ].flat(),
      {
        encoding: 'utf8',
        maxBuffer: 1 << 28,
        env: { ...process.env, RUSTUP_TOOLCHAIN: TOOLCHAIN },
      },
    ),
  )
  const nodes = new Map(graph.nodes.map((node) => [node.id, node]))
  const linked = new Set()
  const visit = (id) => {
    if (linked.has(id)) return
    linked.add(id)
    for (const { pkg, dep_kinds: kinds } of nodes.get(id).deps)
      if (kinds.some(({ kind }) => kind === null)) visit(pkg)
  }
  visit(graph.root)
  return packages
    .filter(({ id, source }) => linked.has(id) && source)
    .map(({ name, version, license, repository, manifest_path: manifest }) =>
      checked({
        name,
        version,
        license: license ?? 'unknown',
        url: repository ?? `https://crates.io/crates/${name}`,
        text: licenseText(dirname(manifest)),
      }),
    )
}

/** The font and icon sections come from GenOffice's own notices, which it keeps up to date. */
const ASSETS = ['Bundled fonts', 'Icon sets drawn inline in the source']
function assetNotices(titles) {
  execFileSync(process.execPath, [join(repo, 'tools/gen-third-party-notices.mjs')], {
    stdio: ['ignore', 'ignore', 'inherit'],
  })
  const notices = readFileSync(join(repo, 'apps/shell/build/THIRD-PARTY-NOTICES.txt'), 'utf8')
  const sections = notices.split(/\n={72}\n(?=\d+\. .+\n={72}\n)/)
  return titles.map((title) => {
    const found = sections.find((section) => section.split('\n', 1)[0].endsWith(`. ${title}`))
    if (!found) throw new Error(`GenOffice's notices have no "${title}" section`)
    return { title, body: found.slice(found.indexOf(line('=')) + 73) }
  })
}

/** Code that GenOffice copied into its sources, each folder with its license. */
function vendoredCode() {
  const packages = join(repo, 'packages')
  return readdirSync(packages)
    .map((name) => join('packages', name, 'src/vendor'))
    .filter((folder) => existsSync(join(repo, folder)))
    .flatMap((folder) => readdirSync(join(repo, folder)).map((name) => join(folder, name)))
    .map((folder) => {
      const text = licenseText(join(repo, folder))
      if (!text) throw new Error(`${folder} has no license file`)
      return `\n${line('-')}\n${folder.replaceAll('\\', '/')}\n${line('-')}\n${text}\n`
    })
}

const byName = (a, b) => a.name.localeCompare(b.name)

export function writeNotices(directories, out, assets = ASSETS) {
  if (!directories.length) throw new Error('the build listed no npm package')
  const packages = directories.map(npmPackage).sort(byName)
  const engine = crates().sort(byName)
  writeFileSync(
    join(out, 'THIRD-PARTY-NOTICES.txt'),
    [
      'clara-office: third-party notices\n\nWhat this build contains besides clara-office and GenOffice. NOTICE covers those two.\n',
      heading(`npm packages (${packages.length})`),
      ...entries(packages),
      heading(`Rust crates in the Excel engine (${engine.length})`),
      ...entries(engine),
      heading('Code copied into the sources'),
      ...vendoredCode(),
      ...assetNotices(assets).flatMap(({ title, body }) => [heading(title), body]),
    ].join(''),
  )
  for (const file of ['LICENSE', 'NOTICE', 'MODIFICATIONS.md'])
    copyFileSync(join(repo, file), join(out, file))
  return { packages, engine }
}
