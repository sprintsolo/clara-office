import {
  decodePDFRawStream,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFRawStream,
  PDFRef,
  PDFString,
} from 'pdf-lib'

const METADATA = PDFName.of('Metadata')
const FILTER = PDFName.of('Filter')
const READABLE_FILTERS = [undefined, '/FlateDecode', '[ /FlateDecode ]']

const escaped = (text: string) =>
  text.replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`)

const inEveryLanguage = (text: string) =>
  `<rdf:Alt><rdf:li xml:lang="x-default">${text}</rdf:li></rdf:Alt>`
const inOrder = (text: string) => `<rdf:Seq><rdf:li>${text}</rdf:li></rdf:Seq>`
const inAnyOrder = (texts: string[]) => () =>
  `<rdf:Bag>${texts.map((text) => `<rdf:li>${escaped(text)}</rdf:li>`).join('')}</rdf:Bag>`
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

const withoutSeparators = (keywords: string) => keywords.replace(/\s*[,，;；]\s*/g, ' ').trim()

/** GenOffice sets all four when one was changed, and an empty one may have a value in the XMP metadata alone. */
function isNew({ context }: PDFDocument, name: string, text: string): boolean {
  const value = context.lookupMaybe(context.trailerInfo.Info, PDFDict)?.lookup(PDFName.of(name))
  const old = value instanceof PDFString || value instanceof PDFHexString ? value.decodeText() : ''
  return name === 'Keywords' ? withoutSeparators(old) !== text : old !== text
}

/**
 * A PDF names its title, author, subject and keywords twice, and Firefox shows the ones in the XMP metadata.
 * pdf-lib changes the other ones alone.
 */
export function changePropertiesInXmpToo(): void {
  const { setTitle, setAuthor, setSubject, setKeywords, setModificationDate } =
    PDFDocument.prototype
  Object.assign(PDFDocument.prototype, {
    setTitle(this: PDFDocument, ...given: Parameters<typeof setTitle>) {
      if (isNew(this, 'Title', given[0]))
        changeXmp(this, (xmp) => withProperty(xmp, 'dc:title', given[0], inEveryLanguage))
      setTitle.apply(this, given)
    },
    setAuthor(this: PDFDocument, author: string) {
      if (isNew(this, 'Author', author))
        changeXmp(this, (xmp) => withProperty(xmp, 'dc:creator', author, inOrder))
      setAuthor.call(this, author)
    },
    setSubject(this: PDFDocument, subject: string) {
      if (isNew(this, 'Subject', subject))
        changeXmp(this, (xmp) => withProperty(xmp, 'dc:description', subject, inEveryLanguage))
      setSubject.call(this, subject)
    },
    setKeywords(this: PDFDocument, keywords: string[]) {
      const text = keywords.join(' ')
      if (isNew(this, 'Keywords', text))
        changeXmp(this, (xmp) =>
          withProperty(
            withProperty(xmp, 'pdf:Keywords', text, asItIs),
            'dc:subject',
            text,
            inAnyOrder(keywords),
          ),
        )
      setKeywords.call(this, keywords)
    },
    setModificationDate(this: PDFDocument, date: Date) {
      setModificationDate.call(this, date)
      changeXmp(this, (xmp) => withProperty(xmp, 'xmp:ModifyDate', date.toISOString(), asItIs))
    },
  })
}
