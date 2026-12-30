import { loadDocxZip } from '../../../../../packages/docx-engine/src/zip-load'
import { addContentTypeOverride } from '../../../../../packages/pptx-engine/src/part-registry'
import { escapeXmlAttr } from '../../../../../packages/pptx-engine/src/xml-utils'
import { PackageArchive, relsPathFor } from '../../../../../packages/pptx-engine/src/zip'
import { ContentTypes, linkedFrom, relative, setText } from '../../append/parts'
import { partOf } from '../../links'
import { childrenOf, nameOf, parse, root, SETTINGS, valueOf, write, type XNode } from './xml'

export const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
const RELATIONSHIPS = 'http://schemas.openxmlformats.org/package/2006/relationships'
export const OFFICE = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
const STORIES = /\/(?:header|footer|footnotes|endnotes|comments)$/

export type Link = { type: string; target: string; external?: boolean }

async function archiveOf(source: Uint8Array): Promise<PackageArchive> {
  const zip = await loadDocxZip(source)
  return PackageArchive.open(await zip.generateAsync({ type: 'uint8array', compression: 'STORE' }))
}

class WordFile {
  readonly main: string
  constructor(readonly archive: PackageArchive) {
    this.main = linkedFrom(archive, '', 'officeDocument')!
  }
  part(type: string): string | undefined {
    const part = linkedFrom(this.archive, this.main, type)
    return part !== undefined && this.archive.has(part) ? part : undefined
  }
  text = (part: string) => this.archive.readText(part)!
  textOf(type: string): string {
    const part = this.part(type)
    return part === undefined ? '' : this.text(part)
  }
  get stories(): string[] {
    const parts = [...this.archive.readRels(this.main).values()]
      .filter(({ type }) => STORIES.test(type))
      .flatMap((link) => partOf(this.main, link) ?? [])
    return [this.main, ...new Set(parts.filter((part) => this.archive.has(part)))]
  }
}

export class Second extends WordFile {
  static open = async (source: Uint8Array) => new Second(await archiveOf(source))
  private readonly trees = new Map<string, XNode[]>()

  tree(part: string): XNode[] {
    const known = this.trees.get(part)
    if (known) return known
    const tree = parse(this.text(part))
    this.trees.set(part, tree)
    return tree
  }
  treeOf(type: string): XNode[] | undefined {
    const part = this.part(type)
    return part === undefined ? undefined : this.tree(part)
  }
  written = (part: string, xml: string) => {
    const tree = this.trees.get(part)
    return tree ? write(tree) : xml
  }
  get body(): XNode {
    const inside = childrenOf(root(this.tree(this.main)))
    return inside.find((node) => nameOf(node) === 'w:body')!
  }
}

export class First extends WordFile {
  static open = async (source: Uint8Array) => new First(await archiveOf(source))

  change(part: string, to: (xml: string) => string): void {
    const xml = this.text(part)
    const changed = to(xml)
    if (changed !== xml) setText(this.archive, part, changed)
  }

  link(from: string, links: readonly Link[]): string[] {
    if (!links.length) return []
    const path = relsPathFor(from)
    const xml = this.archive.readText(path) ?? `${XML}<Relationships xmlns="${RELATIONSHIPS}"/>`
    const last = Math.max(
      0,
      ...[...xml.matchAll(/\bId="rId(\d{1,9})"/g)].map(([, id]) => Number(id)),
    )
    const added = links.map(({ type, target, external }, at) => ({
      id: `rId${last + at + 1}`,
      xml: `<Relationship Id="rId${last + at + 1}" Type="${type}" Target="${escapeXmlAttr(target)}"${external ? ' TargetMode="External"' : ''}/>`,
    }))
    setText(
      this.archive,
      path,
      withLast(xml, 'Relationships', added.map(({ xml }) => xml).join('')),
    )
    return added.map(({ id }) => id)
  }

  ensure(type: string, like: Second, element: string): string {
    const found = this.part(type)
    if (found !== undefined) return found
    const theirs = like.part(type)
    const part = this.freeName(theirs ?? `word/${type}.xml`)
    const open =
      theirs === undefined ? `<${element} xmlns:w="${W}">` : openTag(like.text(theirs), element)
    setText(this.archive, part, `${XML}${open.replace(/\/?>$/, '')}/>`)
    const contentType =
      theirs === undefined
        ? `application/vnd.openxmlformats-officedocument.wordprocessingml.${type}+xml`
        : new ContentTypes(like.archive).of(theirs)
    addContentTypeOverride(this.archive, part, contentType)
    const known = [...like.archive.readRels(like.main).values()].find((link) =>
      link.type.endsWith(`/${type}`),
    )
    this.link(this.main, [
      { type: known?.type ?? `${OFFICE}/${type}`, target: relative(this.main, part) },
    ])
    return part
  }
  private freeName(name: string): string {
    const taken = new Set([...this.archive.entries.keys()].map((part) => part.toLowerCase()))
    if (!taken.has(name.toLowerCase())) return name
    let number = 2
    const next = () => name.replace(/(\.\w+)$/, `${number}$1`)
    while (taken.has(next().toLowerCase())) number++
    return next()
  }

  setting(name: string, element: string | undefined, like: Second): void {
    const part = this.ensure('settings', like, 'w:settings')
    const own = new RegExp(`<${name}(?=[\\s/>])[^>]*?(?:/>|>[\\s\\S]*?</${name}>)`)
    const later = SETTINGS.slice(SETTINGS.indexOf(name) + 1).join('|')
    this.change(part, (xml) => {
      const without = xml.replace(own, '')
      if (element === undefined) return without
      const next = without.search(new RegExp(`<(?:${later})(?=[\\s/>])`))
      return next < 0
        ? withLast(without, 'w:settings', element)
        : without.slice(0, next) + element + without.slice(next)
    })
  }
}

export const openTag = (xml: string, element: string) =>
  new RegExp(`<${element}(?=[\\s/>])(?:"[^"]*"|'[^']*'|[^"'>])*>`).exec(xml)?.[0] ?? `<${element}>`

export function withLast(xml: string, element: string, added: string): string {
  const end = xml.lastIndexOf(`</${element}`)
  if (end >= 0) return xml.slice(0, end) + added + xml.slice(end)
  const open = openTag(xml, element)
  return xml.replace(open, () => `${open.replace(/\s*\/>$/, '')}>${added}</${element}>`)
}

export const flagOn = (settings: XNode[] | undefined, name: string) => {
  const found = settings && childrenOf(root(settings)).find((node) => nameOf(node) === name)
  return !!found && !/^(?:0|false|off)$/.test(valueOf(found) ?? '1')
}
export const namespacesOf = (xml: string, element: string) =>
  new Map(
    [...openTag(xml, element).matchAll(/\sxmlns:([\w.-]+)\s*=\s*["']([^"']*)["']/g)].map(
      ([, prefix, uri]) => [prefix!, uri!],
    ),
  )
