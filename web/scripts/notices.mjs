/** Puts the licenses of everything a web build ships next to it. */
import { execFileSync } from 'node:child_process'
import { copyFileSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { ENGINE, entriesFor, IMAGE_CODEC, LICENSE_FILE, RUST_LIBRARY } from './copied.mjs'
import { TARGET, TOOLCHAIN } from './engine-target.mjs'

const web = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const repo = resolve(web, '..')
const PERMISSIVE =
  /\b(0BSD|Apache-2\.0|BlueOak-1\.0\.0|BSD-[23]-Clause|CC0-1\.0|ISC|MIT|MPL-1\.1|MPL-2\.0|OFL-1\.1|Unicode-3\.0|Unlicense|Zlib)\b/

// These publish a license file and leave the field in package.json empty.
const VERIFIED = { '@univerjs/telemetry': 'Apache-2.0' }

// package.json names the licenses of the source. The license file puts the built dictionary, which
// is what a build ships, under the GPL.
const SHIPPED_APART_UNDER_GPL = { 'dictionary-ko': 'GPL-3.0-or-later' }

const line = (mark) => mark.repeat(72)
const heading = (title) => `\n${line('=')}\n${title}\n${line('=')}\n`

const README_LICENSE = /^#+ licen[cs]e\b[\s\S]*?(?=^#+ |$(?![\s\S]))/im

function licenseText(directory) {
  const files = readdirSync(directory, { withFileTypes: true }).filter((file) => file.isFile())
  const text = ({ name }) => readFileSync(join(directory, name), 'utf8').trim()
  const texts = files.filter(({ name }) => LICENSE_FILE.test(name)).map(text)
  if (texts.length) return [...new Set(texts)].filter(Boolean).join('\n\n')
  const readme = files.find(({ name }) => /^readme\b/i.test(name))
  return (readme && README_LICENSE.exec(text(readme))?.[0].trim()) ?? ''
}

/** Components that share a text are listed together above it. */
function entries(components) {
  const groups = new Map()
  for (const component of components) {
    const text = component.text || 'The package publishes no license text.'
    groups.set(text, [...(groups.get(text) ?? []), component])
  }
  return [...groups].map(([text, group]) => {
    const names = group.map(({ name, version, license, url, details = [] }) =>
      [
        [name, version, `(${license})`].filter(Boolean).join(' '),
        `Source: ${url}`,
        ...details,
      ].join('\n  '),
    )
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

const PACKAGE_FOLDER = /^(.*\/node_modules\/(?:@[^/]+\/)?[^/]+)\//

function sourceUrl(repository) {
  const url = repository?.url ?? repository
  if (!url) return
  if (/^(?:github:)?[\w.-]+\/[\w.-]+$/.test(url))
    return `https://github.com/${url.replace('github:', '')}`
  return url
    .replace(/^git\+/, '')
    .replace(/^(?:git|ssh):\/\/(?:git@)?/, 'https://')
    .replace(/\.git$/, '')
}

function npmPackage(directory) {
  const { name, version, license, repository } = JSON.parse(
    readFileSync(join(directory, 'package.json'), 'utf8'),
  )
  const component = {
    name,
    version,
    license: SHIPPED_APART_UNDER_GPL[name] ?? license ?? VERIFIED[name] ?? 'unknown',
    url: sourceUrl(repository) ?? `https://www.npmjs.com/package/${name}`,
    text: licenseText(directory),
  }
  return name in SHIPPED_APART_UNDER_GPL ? component : checked(component)
}

function engineParts() {
  const {
    packages,
    resolve: graph,
    workspace_members: members,
  } = JSON.parse(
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
  for (const id of members ?? [graph.root]) visit(id)
  const parts = packages.filter(({ id }) => linked.has(id))
  const crates = parts
    .filter(({ source }) => source)
    .map(({ name, version, license, repository, manifest_path: manifest }) =>
      checked({
        name,
        version,
        license: license ?? 'unknown',
        url: repository ?? `https://crates.io/crates/${name}`,
        text: licenseText(dirname(manifest)),
      }),
    )
  const sources = parts
    .filter(({ source }) => !source)
    .flatMap(({ manifest_path: manifest }) => {
      const folder = join(dirname(manifest), 'src')
      return readdirSync(folder, { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map((entry) => join(entry.parentPath, entry.name))
    })
  return { crates, sources }
}

function rustLibraryNotices() {
  const root = execFileSync('rustc', ['--print', 'sysroot'], {
    encoding: 'utf8',
    env: { ...process.env, RUSTUP_TOOLCHAIN: TOOLCHAIN },
  }).trim()
  return join(root, 'share/doc/rust/COPYRIGHT-library.html')
}

const REPOSITORY = 'https://github.com/sprintsolo/clara-office'
const read = (path) => readFileSync(join(repo, path), 'utf8')
const list = (path) => readdirSync(join(repo, path))

function copiedComponent({ files, note, text, ...entry }) {
  const here = files.filter(
    (file) => !/(?:^|\/)node_modules\//.test(file) && file !== ENGINE && file !== IMAGE_CODEC,
  )
  return {
    ...entry,
    details: [text && note, here.length && `In clara-office: ${here.join(', ')}`].filter(Boolean),
    text: text
      ? [text]
          .flat()
          .map((file) => read(file).trim())
          .join('\n\n')
      : note,
  }
}

const byName = (a, b) => a.name.localeCompare(b.name)

export function writeNotices(absoluteSources, out, { withEngine = true } = {}) {
  const slashed = [...new Set(absoluteSources.map((file) => file.replaceAll('\\', '/')))]
  const directories = new Set(slashed.map((file) => PACKAGE_FOLDER.exec(file)?.[1]).filter(Boolean))
  if (!directories.size) throw new Error('the build listed no npm package')
  const { crates, sources } = withEngine ? engineParts() : { crates: [], sources: [] }
  const modules = withEngine ? [ENGINE, IMAGE_CODEC] : []
  const inRepo = [...slashed, ...sources].map((file) => relative(repo, file).replaceAll('\\', '/'))
  const copied = entriesFor([...inRepo, ...modules], { read, list })
  const packages = [...directories].map(npmPackage).sort(byName)
  const engine = crates.sort(byName)
  const { version } = JSON.parse(read('web/package.json'))
  const { base } = JSON.parse(read('web/upstream.json'))
  writeFileSync(
    join(out, 'THIRD-PARTY-NOTICES.txt'),
    [
      'clara-office: third-party notices\n\nWhat this build contains besides clara-office and GenOffice. NOTICE covers those two and states that the Clara name and logo marks are not licensed under the Apache License, Version 2.0 (Section 6, Trademarks).\n',
      heading(`Copied code, data and fonts (${copied.length})`),
      `\nThe files named here are in ${REPOSITORY}, version ${version}.\nGenOffice, where they come from, has them at https://github.com/genspark-ai/genoffice/tree/${base}.\nFor a license that asks for the source code, such as the MPL-2.0, that is where it is.\n`,
      ...entries(copied.map(copiedComponent)),
      heading(`npm packages (${packages.length})`),
      ...entries(packages),
      ...(withEngine
        ? [heading(`Rust crates in WebAssembly modules (${engine.length})`), ...entries(engine)]
        : []),
    ].join(''),
  )
  if (withEngine) copyFileSync(rustLibraryNotices(), join(out, RUST_LIBRARY))
  const licenses = list('.').filter((name) => name.startsWith('LICENSE'))
  for (const file of [...licenses, 'NOTICE', 'MODIFICATIONS.md'])
    copyFileSync(join(repo, file), join(out, file))
  return { packages, engine, copied }
}
