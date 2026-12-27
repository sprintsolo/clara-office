import type { ElementClipboardItem, SlideBundle } from '@genoffice/pptx-engine'

type Bytes = Readonly<Record<string, string>>
type Shared<T> = Omit<T, 'parts'> & { parts?: string[] }

export type Copied =
  | { kind: 'elements'; items: ElementClipboardItem[] }
  | { kind: 'slides'; bundles: SlideBundle[]; pngs?: string[] }

export const reading: {
  arriving: Copied | null
  taken: { items: ElementClipboardItem[]; bundles: SlideBundle[] } | null
} = { arriving: null, taken: null }

interface Packed {
  kind: Copied['kind']
  parts: Bytes
  items: Shared<ElementClipboardItem>[] | PackedSlide[]
  pngs?: string[]
}
type PackedSlide = Omit<Shared<SlideBundle>, 'chain'> & {
  chain?: Shared<NonNullable<SlideBundle['chain']>>
}

const MOST_CHARACTERS = 200_000_000

const sum = (strings: string[] = []) => strings.reduce((size, each) => size + each.length, 0)

export function pack(copied: Copied): string | null {
  const parts: Record<string, string> = {}
  let size = copied.kind === 'slides' ? sum(copied.pngs) : 0
  const share = <T extends { parts?: Bytes }>(owner: T): Shared<T> => {
    const { parts: own, ...rest } = owner
    if (!own) return rest
    for (const [path, bytes] of Object.entries(own)) {
      if (!(path in parts)) size += bytes.length
      parts[path] = bytes
    }
    return { ...rest, parts: Object.keys(own) }
  }
  const packed: Packed =
    copied.kind === 'elements'
      ? {
          kind: 'elements',
          parts,
          items: copied.items.map(({ member: _whereItStoodInItsGroup, ...item }) => share(item)),
        }
      : {
          kind: 'slides',
          parts,
          items: copied.bundles.map(({ chain, ...bundle }) => ({
            ...share(bundle),
            ...(chain ? { chain: share(chain) } : {}),
          })),
          ...(copied.pngs ? { pngs: copied.pngs } : {}),
        }
  return size > MOST_CHARACTERS ? null : JSON.stringify(packed)
}

function check(holds: boolean): asserts holds {
  if (!holds) throw new Error('the clipboard holds no copy that this editor made')
}
type Read<T> = (value: unknown) => T
const matching =
  (pattern: RegExp): Read<string> =>
  (value) => {
    check(typeof value === 'string' && pattern.test(value))
    return value
  }
const text = matching(/^\P{Cc}*$/u)
const optional =
  <T>(read: Read<T>): Read<T | undefined> =>
  (value) =>
    value === undefined ? undefined : read(value)
const flag: Read<true | undefined> = (value) => {
  check(value === undefined || value === true)
  return value
}
const list =
  <T>(read: Read<T>): Read<T[]> =>
  (value) => {
    check(Array.isArray(value))
    return value.map(read)
  }
const fields = (value: unknown): Record<string, unknown> => {
  check(typeof value === 'object' && value !== null && !Array.isArray(value))
  return value as Record<string, unknown>
}
const record =
  (key: Read<string>, value: Read<string>): Read<Record<string, string>> =>
  (all) =>
    Object.fromEntries(Object.entries(fields(all)).map(([name, each]) => [key(name), value(each)]))

// The engine writes these into XML as they are.
const id = matching(/^[\w.-]+$/)
const relationshipType = matching(/^[\w:/.#-]+$/)
const contentType = matching(/^[\w.+/;= -]+$/)
const path = matching(/^(?!\/|_rels\/)(?!.*(?:^|\/)\.{1,2}(?:\/|$))[^"'<>&\\$[\]\p{Cc}]+$/su)
const extensionOrPath: Read<string> = (value) =>
  typeof value === 'string' && value.includes('/') ? path(value) : matching(/^\w+$/)(value)
const base64 = matching(/^[A-Za-z0-9+/]*={0,2}$/)
const length: Read<number> = (value) => {
  check(Number.isSafeInteger(value) && (value as number) > 0)
  return value as number
}
// The engine finds elements by their text and would find them in a comment as well.
const markup = matching(/^(?![^]*<!)\s*</)
function rootOf(document: string): Element {
  const read = new DOMParser().parseFromString(document, 'application/xml')
  check(read.doctype === null && read.getElementsByTagName('parsererror').length === 0)
  return read.documentElement
}
const slideDocument: Read<string> = (value) => {
  const xml = markup(value)
  check(rootOf(xml).localName === 'sld')
  return xml
}
const OBJECTS = ['sp', 'pic', 'graphicFrame', 'grpSp', 'cxnSp', 'AlternateContent']
/** An element uses the namespaces that its slide declares. */
const xmlOfObject: Read<string> = (value) => {
  const xml = markup(value)
  const prefixes = new Set(
    [...xml.matchAll(/[\s</]([A-Za-z_][\w.-]*):[\w.-]+/g)].map(([, prefix]) => prefix!),
  )
  for (const reserved of ['xml', 'xmlns']) prefixes.delete(reserved)
  const declared = [...prefixes].map((prefix) => ` xmlns:${prefix}="any"`).join('')
  const { children } = rootOf(`<slide${declared}>${xml}</slide>`)
  check([...children].every(({ localName }) => OBJECTS.includes(localName)))
  return xml
}
function checkPart(name: string, base64: string): void {
  if (!/\.(?:xml|rels)$/i.test(name)) return
  const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0))
  const isUtf16 = (first: number, second: number) => bytes[0] === first && bytes[1] === second
  const encoding = isUtf16(0xff, 0xfe) ? 'utf-16le' : isUtf16(0xfe, 0xff) ? 'utf-16be' : 'utf-8'
  rootOf(new TextDecoder(encoding).decode(bytes))
}

const defined = <T extends object>(value: T): T =>
  Object.fromEntries(Object.entries(value).filter(([, each]) => each !== undefined)) as T

export function unpack(packed: string): Copied {
  const { kind, parts: all, items, pngs } = fields(JSON.parse(packed))
  const bytes = record(path, base64)(all)
  for (const [name, part] of Object.entries(bytes)) checkPart(name, part)
  const partsOf: Read<Record<string, string>> = (names) =>
    Object.fromEntries(
      list(path)(names).map((name) => {
        check(Object.hasOwn(bytes, name))
        return [name, bytes[name]!]
      }),
    )
  const target = (external: unknown): Read<string> => (external ? text : path)

  const item: Read<ElementClipboardItem> = (value) => {
    const one = fields(value)
    return defined({
      xml: xmlOfObject(one.xml),
      rels: list((each) => {
        const rel = fields(each)
        return defined({
          rid: id(rel.rid),
          type: relationshipType(rel.type),
          target: target(rel.external)(rel.target),
          external: flag(rel.external),
        })
      })(one.rels),
      parts: optional(partsOf)(one.parts),
      contentTypes: optional(record(extensionOrPath, contentType))(one.contentTypes),
    }) as ElementClipboardItem
  }
  const slide: Read<SlideBundle> = (value) => {
    const one = fields(value)
    const chain = one.chain === undefined ? undefined : fields(one.chain)
    const size = one.slideSize === undefined ? undefined : fields(one.slideSize)
    return defined({
      slideXml: slideDocument(one.slideXml),
      rels: list((each) => {
        const rel = fields(each)
        return defined({
          id: id(rel.id),
          type: relationshipType(rel.type),
          target: target(rel.external)(rel.target),
          external: flag(rel.external),
          layout: flag(rel.layout),
        })
      })(one.rels),
      parts: partsOf(one.parts),
      contentTypes: record(extensionOrPath, contentType)(one.contentTypes),
      layoutName: optional(text)(one.layoutName),
      slideSize: size && { cx: length(size.cx), cy: length(size.cy) },
      chain:
        chain &&
        defined({
          layoutPath: path(chain.layoutPath),
          masterPath: path(chain.masterPath),
          themePath: optional(path)(chain.themePath),
          parts: partsOf(chain.parts),
          contentTypes: record(extensionOrPath, contentType)(chain.contentTypes),
        }),
    }) as SlideBundle
  }

  if (kind === 'elements') return { kind, items: list(item)(items) }
  check(kind === 'slides')
  return defined({ kind, bundles: list(slide)(items), pngs: optional(list(base64))(pngs) })
}
