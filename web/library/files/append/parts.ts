import JSZip from 'jszip'
import { addContentTypeOverride } from '../../../../packages/pptx-engine/src/part-registry'
import { escapeXmlAttr } from '../../../../packages/pptx-engine/src/xml-utils'
import { relsPathFor, type PackageArchive } from '../../../../packages/pptx-engine/src/zip'
import { partOf } from '../links'

const CONTENT_TYPES = '[Content_Types].xml'
/** GenOffice marks the picture of a 3D model with the path of the model. */
const MODEL = /aislides-3d:(ppt\/media\/[^"'&<\s]+)/g

type Archive = PackageArchive

export function unescaped(name: string): string {
  try {
    return decodeURIComponent(name)
  } catch {
    return name
  }
}

export class ContentTypes {
  private readonly byName = new Map<string, string>()
  readonly byEnding = new Map<string, string>()

  constructor(archive: Archive) {
    const xml = archive.readText(CONTENT_TYPES) ?? ''
    const attribute = (tag: string, name: string) =>
      new RegExp(`\\b${name}\\s*=\\s*["']([^"']*)["']`).exec(tag)?.[1]
    for (const [tag, kind] of xml.matchAll(/<(Default|Override)\b[^>]*>/g)) {
      const type = attribute(tag, 'ContentType') ?? ''
      if (kind === 'Default')
        this.byEnding.set((attribute(tag, 'Extension') ?? '').toLowerCase(), type)
      else
        this.byName.set(
          unescaped((attribute(tag, 'PartName') ?? '').replace(/^\//, '')).toLowerCase(),
          type,
        )
    }
  }

  of = (part: string) =>
    this.byName.get(part.toLowerCase()) ?? this.byEnding.get(endingOf(part)) ?? ''
}
export const endingOf = (part: string) => /\.([^./]*)$/.exec(part)?.[1]?.toLowerCase() ?? ''

/** Programs look for the list of types at the start. */
export function packed({ entries }: Archive): Promise<Uint8Array> {
  const zip = new JSZip()
  for (const name of new Set([CONTENT_TYPES, ...entries.keys()])) zip.file(name, entries.get(name)!)
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' })
}

export const setText = (archive: Archive, part: string, xml: string) =>
  archive.entries.set(part, Buffer.from(xml, 'utf8'))

export function linkedFrom(archive: Archive, part: string, type: string): string | undefined {
  const link = [...archive.readRels(part).values()].find((each) => each.type.endsWith(`/${type}`))
  return link && partOf(part, link)
}

export const relative = (from: string, to: string) => {
  const [folders, path] = [from.split('/').slice(0, -1), to.split('/')]
  const shared = folders.findIndex((folder, at) => folder !== path[at])
  const same = shared < 0 ? folders.length : shared
  return [...folders.slice(same).map(() => '..'), ...path.slice(same)].join('/')
}

export class PartsCopy {
  readonly to = new Map<string, string>()
  private readonly copied: string[] = []
  private readonly types: ContentTypes
  private readonly taken: Set<string>
  private readonly highest = new Map<string, number>()

  constructor(
    private readonly from: Archive,
    private readonly into: Archive,
    /** The names under which GenOffice looks for a kind of part. */
    private readonly names: Readonly<Record<string, string>> = {},
  ) {
    this.types = new ContentTypes(from)
    /** Programs that read a package do not tell part names apart by case. */
    this.taken = new Set([...into.entries.keys()].map((name) => name.toLowerCase()))
    for (const link of linksToNothing(into)) this.taken.add(link.toLowerCase())
    for (const name of this.taken) {
      const { base, number = 0 } = numbered(name)
      this.highest.set(base, Math.max(this.highest.get(base) ?? 0, number))
    }
  }

  typeOf = (part: string) => this.types.of(part)

  use(part: string, here: string): void {
    this.to.set(part, here)
  }

  take(root: string): void {
    const waiting = [root]
    for (let part = waiting.pop(); part !== undefined; part = waiting.pop()) {
      if (this.to.has(part)) continue
      this.to.set(part, this.freeName(part))
      if (!this.from.has(part)) continue
      this.copied.push(part)
      for (const link of this.from.readRels(part).values()) {
        const target = partOf(part, link)
        if (target) waiting.push(target)
      }
      if (/^ppt\/slide[^/]*\/[^/]+\.xml$/.test(part))
        for (const [, model] of this.from.readText(part)!.matchAll(MODEL)) waiting.push(model!)
    }
  }

  private freeName(part: string): string {
    const [, kind = ''] = /\.(\w+)\+xml$/.exec(this.typeOf(part)) ?? []
    const name = this.names[kind] ?? part.replace(/[^\w./-]/g, '_')
    const { base, number, ending } = numbered(name)
    if (number === undefined && this.isFree(name)) return this.reserve(name)
    const key = base.toLowerCase()
    let next = this.highest.get(key) ?? 0
    let free: string
    do free = `${base}${++next}${ending}`
    while (!this.isFree(free))
    this.highest.set(key, next)
    return this.reserve(free)
  }
  private isFree = (name: string) =>
    !this.into.has(name) &&
    !this.taken.has(name.toLowerCase()) &&
    !this.taken.has(relsPathFor(name).toLowerCase())
  private reserve(name: string): string {
    this.taken.add(name.toLowerCase())
    return name
  }

  write(rewrite: (xml: string, part: string) => string): void {
    for (const part of this.copied) {
      const here = this.to.get(part)!
      const xml = endingOf(part) === 'xml' ? this.from.readText(part)! : ''
      const own = xml && rewrite(this.withPaths(xml), part)
      if (own === xml) this.into.entries.set(here, this.from.readBytes(part)!)
      else setText(this.into, here, own)
      const links = this.from.readText(relsPathFor(part))
      if (links !== null) setText(this.into, relsPathFor(here), this.linksHere(part, links))
    }
    this.declare()
  }

  textOf = (part: string) => this.withPaths(this.from.readText(part)!)
  withPaths = (text: string) =>
    text.replace(MODEL, (whole, model: string) => whole.replace(model, this.to.get(model) ?? model))

  private linksHere(part: string, links: string): string {
    const known = this.from.readRels(part)
    return links.replace(/<Relationship\b[^>]*>/g, (tag) => {
      const link = known.get(/\sId\s*=\s*["']([^"']*)["']/.exec(tag)?.[1] ?? '')
      const target = link && partOf(part, link)
      const here = target && this.to.get(target)
      if (!here) return tag
      const [, ...inside] = link.target.split('#')
      const path = [relative(this.to.get(part)!, here), ...inside].join('#')
      return tag.replace(
        /\sTarget\s*=\s*(?:"[^"]*"|'[^']*')/,
        () => ` Target="${escapeXmlAttr(path)}"`,
      )
    })
  }

  private declare(): void {
    const known = new ContentTypes(this.into)
    for (const part of this.copied) {
      const [here, type, ending] = [this.to.get(part)!, this.typeOf(part), endingOf(part)]
      if (this.types.byEnding.get(ending) === type && !known.byEnding.has(ending)) {
        const xml = this.into.readText(CONTENT_TYPES)!
        const entry = `<Default Extension="${escapeXmlAttr(ending)}" ContentType="${escapeXmlAttr(type)}"/>`
        setText(
          this.into,
          CONTENT_TYPES,
          xml.replace(/<Types\b[^>]*>/, (open) => open + entry),
        )
        known.byEnding.set(ending, type)
      } else if (type && known.of(here) !== type) addContentTypeOverride(this.into, here, type)
    }
  }
}

function* linksToNothing(archive: Archive): Generator<string> {
  for (const name of archive.entries.keys()) {
    const [, folder, file] = /^(.*?)_rels\/([^/]+)\.rels$/.exec(name) ?? []
    if (folder === undefined || !file) continue
    for (const link of archive.readRels(folder + file).values()) {
      const part = partOf(folder + file, link)
      if (part && !archive.has(part)) yield part
    }
  }
}

function numbered(part: string): { base: string; number?: number; ending: string } {
  const [, base = part, digits, ending = ''] = /^(.*?)(\d{0,9})(\.[^./]*)?$/.exec(part) ?? []
  return { base, ending, ...(digits && { number: Number(digits) }) }
}
