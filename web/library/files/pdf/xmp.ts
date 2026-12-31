import type { MetadataInput } from '../../../../apps/pdf/src/shared/ipc'

const NAMESPACES = {
  rdf: 'http://www.w3.org/1999/02/22-rdf-syntax-ns#',
  dc: 'http://purl.org/dc/elements/1.1/',
  pdf: 'http://ns.adobe.com/pdf/1.3/',
  xmp: 'http://ns.adobe.com/xap/1.0/',
}
const END = '</rdf:RDF>'

const escaped = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const items = (kind: string, texts: readonly string[], language = '') =>
  `<rdf:${kind}>${texts.map((text) => `<rdf:li${language}>${escaped(text)}</rdf:li>`).join('')}</rdf:${kind}>`
const inAnyLanguage = (text: string) => items('Alt', [text], ' xml:lang="x-default"')

/** An entry stands as an element, as an empty one, or as an attribute of the description. */
const formsOf = (name: string) =>
  new RegExp(
    `<${name}(?:\\s[^<>]*)?/>|<${name}(?:\\s[^<>]*)?>[^]*?</${name}>|(?<=<rdf:Description\\b[^<>]*)\\s${name}\\s*=\\s*(?:"[^"]*"|'[^']*')`,
    'g',
  )

function entriesOf({ title, author, subject, keywords }: MetadataInput): [string, string][] {
  const words = keywords?.split(/[,;]/).flatMap((word) => word.trim() || [])
  const written: [string, string | undefined, (text: string) => string][] = [
    ['dc:title', title, inAnyLanguage],
    ['dc:creator', author, (text) => items('Seq', [text])],
    ['dc:description', subject, inAnyLanguage],
    ['pdf:Keywords', keywords, escaped],
    ['dc:subject', keywords, () => items('Bag', words!)],
  ]
  return written.flatMap(([name, text, write]) =>
    text === undefined ? [] : [[name, text && write(text)]],
  )
}

/** The second place of the properties, which many programs read before the first one. */
export function withProperties(packet: string, metadata: MetadataInput, now: Date): string {
  if (!packet.includes(END)) return packet
  const dates = ['xmp:ModifyDate', 'xmp:MetadataDate']
    .filter((name) => packet.search(formsOf(name)) >= 0)
    .map((name): [string, string] => [name, now.toISOString()])
  const entries = [...entriesOf(metadata), ...dates]
  const without = entries.reduce((text, [name]) => text.replace(formsOf(name), ''), packet)
  const elements = entries.flatMap(([name, value]) => (value ? `<${name}>${value}</${name}>` : []))
  const spaces = Object.entries(NAMESPACES).map(([prefix, uri]) => `xmlns:${prefix}="${uri}"`)
  const description = `<rdf:Description rdf:about="" ${spaces.join(' ')}>${elements.join('')}</rdf:Description>`
  const end = without.lastIndexOf(END)
  return without.slice(0, end) + (elements.length ? description : '') + without.slice(end)
}
