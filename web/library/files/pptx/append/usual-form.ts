import { reparseDeck, type OpenedPptx } from '@genoffice/pptx-engine'
import { relsPathFor, type PackageArchive } from '../../../../../packages/pptx-engine/src/zip'
import { partOf } from '../../links'
import { ContentTypes, linkedFrom, setText, unescaped } from '../../append/parts'

const PRESENTATION = 'ppt/presentation.xml'
const ONLY_ONCE = {
  commentAuthors: 'ppt/commentAuthors.xml',
  authors: 'ppt/authors.xml',
  tableStyles: 'ppt/tableStyles.xml',
}
const OF_OFFICE = /^application\/vnd\.(?:openxmlformats-officedocument|ms-)[^;]*\+xml$/

/** A package may write a name with escapes, in another case or elsewhere, and XML may use single quotes. GenOffice reads one form of each. */
export function inUsualForm(opened: OpenedPptx): OpenedPptx {
  const { archive } = opened
  const before = new Map(archive.entries)
  withoutEscapes(archive)
  inOneCase(archive)
  const types = new ContentTypes(archive)
  for (const name of archive.entries.keys())
    if (OF_OFFICE.test(types.of(name))) quoteDouble(archive, name)
  for (const [link, usual] of Object.entries(ONLY_ONCE)) {
    const part = linkedFrom(archive, PRESENTATION, link)
    if (part && !archive.has(usual) && archive.has(part))
      archive.entries.set(usual, archive.readBytes(part)!)
  }
  const changed = [...archive.entries].some(([name, bytes]) => before.get(name) !== bytes)
  return changed ? reparseDeck(opened) : opened
}

function withoutEscapes(archive: PackageArchive): void {
  for (const [name, bytes] of [...archive.entries]) {
    const plain = unescaped(name)
    if (plain === name || archive.has(plain)) continue
    archive.entries.delete(name)
    archive.entries.set(plain, bytes)
  }
}

function inOneCase(archive: PackageArchive): void {
  const names = new Map([...archive.entries.keys()].map((name) => [name.toLowerCase(), name]))
  const waiting = [...archive.entries.keys()]
  const callAlso = (part: string) => {
    const other = !archive.has(part) && names.get(part.toLowerCase())
    if (!other) return
    archive.entries.set(part, archive.readBytes(other)!)
    waiting.push(part)
  }
  for (let name = waiting.pop(); name; name = waiting.pop()) {
    const [, folder, file] = /^(.*?)_rels\/([^/]+)\.rels$/.exec(name) ?? []
    if (folder === undefined || !file) {
      callAlso(relsPathFor(name))
      continue
    }
    for (const link of archive.readRels(folder + file).values()) {
      const part = partOf(folder + file, link)
      if (part) callAlso(part)
    }
  }
}

const TAG_WITH_VALUES = /<[\w:.-]+(?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))+/g

export function quoteDouble(archive: PackageArchive, part: string): void {
  const xml = archive.readText(part)
  if (!xml || !/=\s*'/.test(xml)) return
  const quoted = xml.replace(TAG_WITH_VALUES, (tag) =>
    tag.replace(/=\s*("[^"]*"|'[^']*')/g, (_, value: string) =>
      value[0] === '"' ? `=${value}` : `="${value.slice(1, -1).replace(/"/g, '&quot;')}"`,
    ),
  )
  if (quoted !== xml) setText(archive, part, quoted)
}
