import type { Finder } from './finder'

const PIECES = /<!--[^]*?(?:-->|$)|<!\[CDATA\[[^]*?(?:\]\]>|$)|<[^<>]*>|[^<]+|</g
const TAGS = /<!--[^]*?-->|<!\[CDATA\[|\]\]>|<[^<>]*>/g
const ENDS =
  /^<\/?(?:[\w.-]+:)?(?:p|br|div|li|h\d?|t[dhr]|c|v|is|si|row|cell|tab|table-cell|lineBreak|cr|title|Seq|Bag|Alt)\b/i
const VALUES = /=\s*(?:"[^"]*"|'[^']*')/g
const TAG = /^<(\/?)([\w:.-]+)[^]*?(\/?)>$/

const PREFIXES =
  'x|xml|xmlns|rdf|dc|dcterms|cp|vt|xmp\\w*|xap\\w*|st(?:Evt|Ref|Dim|Fnt|Job|Ver)|pdf|pdfa\\w*|pdfuaid|photoshop|tiff|exif|aux|w\\d*|r|wp|a|pic|xdr|c|p|mc'
const OF_XHTML =
  'xmlns|html|head|body|title|style|class|dir|lang|p|br|div|span|b|i|u|sup|sub|em|strong|a|href|ul|ol|li|table|tr|td|th|font|img|src'
const OWNERS =
  'ns\\.adobe\\.com|www\\.w3\\.org|purl\\.org|www\\.xfa\\.org|www\\.aiim\\.org|schemas\\.(?:openxmlformats|microsoft)\\.(?:org|com)'
const TIME = '\\d{4}-\\d\\d-\\d\\dT[\\d:.]+(?:Z|[-+]\\d\\d:\\d\\d)?'
const HEADER = /^<\?(?:xpacket|xml)\s/
const VALUE_OR_GIVEN_NAME = new RegExp(
  `("[^"]*"|'[^']*')|(?<=^</?|\\s)(?:(?:${PREFIXES}):[\\w.-]+|${OF_XHTML})(?=[\\s=/>])`,
  'gi',
)
const GIVEN = new RegExp(`^\\s*(?:adobe:ns:meta/|https?://(?:${OWNERS})/[^\\s"'<>]*|${TIME})\\s*$`)
const isGiven = (value: string) => GIVEN.test(value.replace(/^=?\s*["']|["']$/g, ''))

const blank = (text: string) => ' '.repeat(text.length)

export const withGivenBlanked = (markup: string): string =>
  markup.replace(PIECES, (piece) => {
    if (piece.startsWith('<!')) return piece
    if (HEADER.test(piece) || isGiven(piece)) return blank(piece)
    if (!piece.startsWith('<')) return piece
    return piece.replace(VALUE_OR_GIVEN_NAME, (each, value?: string) =>
      value && !isGiven(value) ? each : blank(each),
    )
  })

const withoutTags = (markup: string): string =>
  markup.replace(PIECES, (piece) => {
    if (isGiven(piece)) return blank(piece)
    return piece.replace(TAGS, (tag) => (ENDS.test(tag) ? '\n' : ''))
  })

export const saidByMarkup = (markup: string): string[] => [
  withGivenBlanked(markup),
  withoutTags(markup),
]

export function maskedMarkup(
  markup: string,
  finder: Finder,
  onMasked: (path: readonly string[]) => void = () => {},
): string | undefined {
  const path: string[] = []
  const inText = (text: string, ...more: string[]) => {
    if (isGiven(text)) return text
    const masked = finder.masked(text)
    if (masked !== text) onMasked([...path, ...more])
    return masked
  }
  const masked = markup.replace(PIECES, (piece) => {
    if (piece.startsWith('<!--')) return finder.isIn(piece) ? '' : piece
    if (!piece.startsWith('<') || piece.startsWith('<![CDATA[')) return inText(piece)
    const [, closes, element, isEmpty] = TAG.exec(piece) ?? []
    if (!element) return piece
    if (closes) path.pop()
    else path.push(element)
    const written = piece.replace(VALUES, (value, at: number) =>
      inText(value, /([\w:.-]+)\s*$/.exec(piece.slice(0, at))?.[1] ?? ''),
    )
    if (isEmpty) path.pop()
    return written
  })
  return saidByMarkup(masked).some((text) => finder.isIn(text)) ? undefined : masked
}
