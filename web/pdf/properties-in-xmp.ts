import {
  decodePDFRawStream,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFRawStream,
  PDFRef,
} from 'pdf-lib'

const METADATA = PDFName.of('Metadata')
const FILTER = PDFName.of('Filter')
const READABLE_FILTERS = [undefined, '/FlateDecode', '[ /FlateDecode ]']

const escaped = (text: string) =>
  text.replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`)

const inEveryLanguage = (text: string) =>
  `<rdf:Alt><rdf:li xml:lang="x-default">${text}</rdf:li></rdf:Alt>`
const inOrder = (text: string) => `<rdf:Seq><rdf:li>${text}</rdf:li></rdf:Seq>`
const asItIs = (text: string) => text

function withProperty(
  xmp: string,
  name: string,
  value: string,
  written: (text: string) => string,
): string {
  const text = escaped(value)
  return xmp
    .replace(
      new RegExp(`<${name}(?=[\\s/>])[^>]*?(?:/>|>[^]*?</${name}\\s*>)`, 'g'),
      () => `<${name}>${written(text)}</${name}>`,
    )
    .replace(
      new RegExp(`(\\s${name}\\s*=\\s*)(?:"[^"]*"|'[^']*')`, 'g'),
      (_, start: string) => `${start}"${text}"`,
    )
}

function changeXmp(document: PDFDocument, change: (xmp: string) => string): void {
  const place = document.catalog.get(METADATA)
  const stream = document.context.lookup(place)
  if (!(place instanceof PDFRef && stream instanceof PDFRawStream)) return
  if (!READABLE_FILTERS.includes(stream.dict.lookup(FILTER)?.toString())) return
  const xmp = new TextDecoder('utf-8', { ignoreBOM: true }).decode(
    decodePDFRawStream(stream).decode(),
  )
  const changed = change(xmp)
  if (changed === xmp) return
  const dict = stream.dict.clone()
  dict.delete(FILTER)
  dict.delete(PDFName.of('DecodeParms'))
  document.context.assign(place, PDFRawStream.of(dict, new TextEncoder().encode(changed)))
}

const withKeywords = (xmp: string, keywords: string, each: readonly string[]) => {
  const words = each.map((word) => `<rdf:li>${escaped(word)}</rdf:li>`).join('')
  const changed = withProperty(xmp, 'pdf:Keywords', keywords, asItIs)
  return withProperty(changed, 'dc:subject', keywords, () => `<rdf:Bag>${words}</rdf:Bag>`)
}

/** pdf-lib takes the keywords one by one and writes them without what stood between them. */
export function setKeywordsAsGiven(document: PDFDocument, keywords: string): void {
  const { context } = document
  context
    .lookup(context.trailerInfo.Info, PDFDict)
    .set(PDFName.of('Keywords'), PDFHexString.fromText(keywords))
  const each = keywords.split(/[,;]/).flatMap((word) => word.trim() || [])
  changeXmp(document, (xmp) => withKeywords(xmp, keywords, each))
}

/**
 * A PDF names its title, author, subject and keywords twice, and Firefox and Acrobat show the ones in the XMP metadata.
 * pdf-lib changes the other ones alone.
 */
export function changePropertiesInXmpToo(): void {
  const { setTitle, setAuthor, setSubject, setKeywords, setModificationDate } =
    PDFDocument.prototype
  Object.assign(PDFDocument.prototype, {
    setTitle(this: PDFDocument, ...given: Parameters<typeof setTitle>) {
      setTitle.apply(this, given)
      changeXmp(this, (xmp) => withProperty(xmp, 'dc:title', given[0], inEveryLanguage))
    },
    setAuthor(this: PDFDocument, author: string) {
      setAuthor.call(this, author)
      changeXmp(this, (xmp) => withProperty(xmp, 'dc:creator', author, inOrder))
    },
    setSubject(this: PDFDocument, subject: string) {
      setSubject.call(this, subject)
      changeXmp(this, (xmp) => withProperty(xmp, 'dc:description', subject, inEveryLanguage))
    },
    setKeywords(this: PDFDocument, keywords: string[]) {
      setKeywords.call(this, keywords)
      changeXmp(this, (xmp) => withKeywords(xmp, keywords.join(' '), keywords))
    },
    setModificationDate(this: PDFDocument, date: Date) {
      setModificationDate.call(this, date)
      changeXmp(this, (xmp) => withProperty(xmp, 'xmp:ModifyDate', date.toISOString(), asItIs))
    },
  })
}
