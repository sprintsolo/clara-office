import type { Finder } from './finder'
import { maskedMarkup } from './markup'
import { decoded, readingsOf } from './text-bytes'

const SMALL_PICTURES =
  /<([\w-]+:Thumbnails|[\w-]+GImg:image)\b[^>]*?(?:\/>|>[^]*?<\/\1\s*>)|\s[\w-]+GImg:image\s*=\s*(?:"[^"]*"|'[^']*')/g
const PROPERTIES = new Map([
  ['title', 'Title'],
  ['creator', 'Author'],
  ['description', 'Subject'],
  ['subject', 'Keywords'],
])
const WHOLE = 'Metadata'
const AROUND = /^(?:x|rdf|xml):/

const propertyAt = (path: readonly string[]): string => {
  const element = path.findLast((each) => !AROUND.test(each)) ?? WHOLE
  const plain = element.replace(/^.*:/, '')
  return PROPERTIES.get(plain) ?? plain
}

export function withoutWordsInMetadata(
  packet: Uint8Array,
  finder: Finder,
): { left: Uint8Array | undefined; properties: ReadonlySet<string> } {
  const properties = new Set<string>()
  const xmp = decoded(packet, 'utf-8') ?? readingsOf(packet).at(-1)!
  const nothing = { left: undefined, properties: new Set([WHOLE]) }
  if (!xmp.includes('<')) return nothing
  const plain = xmp.replace(SMALL_PICTURES, '')
  const masked = maskedMarkup(plain, finder, (path) => properties.add(propertyAt(path)))
  if (masked === undefined) return nothing
  if (masked === xmp) return { left: packet, properties }
  return { left: new TextEncoder().encode(masked), properties }
}
