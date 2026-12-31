import {
  decodePDFRawStream,
  PDFDocument,
  PDFInvalidObject,
  PDFName,
  PDFString,
  type PDFContext,
  type PDFRawStream,
  type PDFStream,
} from 'pdf-lib'
import { beforeAll, describe, expect, test, vi } from 'vitest'
import { applySaveRequest } from '../../apps/pdf/src/main/save-pdf'
import type { MetadataInput } from '../../apps/pdf/src/shared/ipc'
import { changePropertiesInXmpToo } from '../pdf/properties-in-xmp'

const METADATA = PDFName.of('Metadata')
const PACKET_START = '<?xpacket begin="\uFEFF" id="W5M0MpCehiHzreSzNTczkc9d"?>'
const PACKET_END = `${' '.repeat(200)}\n<?xpacket end="w"?>`

const OF_LIBREOFFICE = `${PACKET_START}
<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
<rdf:Description rdf:about="" xmlns:pdfaid="http://www.aiim.org/pdfa/ns/id/"><pdfaid:part>2</pdfaid:part></rdf:Description>
<rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/">
<dc:title>
 <rdf:Alt>
  <rdf:li xml:lang="x-default">초안</rdf:li>
 </rdf:Alt>
</dc:title>
<dc:creator><rdf:Seq><rdf:li>한빛상사</rdf:li></rdf:Seq></dc:creator>
<dc:subject><rdf:Bag><rdf:li>계약</rdf:li></rdf:Bag></dc:subject>
<dc:description><rdf:Alt><rdf:li xml:lang="x-default">용역</rdf:li></rdf:Alt></dc:description>
</rdf:Description>
<rdf:Description rdf:about="" xmlns:pdf="http://ns.adobe.com/pdf/1.3/"><pdf:Producer>LibreOffice</pdf:Producer><pdf:Keywords>계약</pdf:Keywords></rdf:Description>
<rdf:Description rdf:about="" xmlns:xmp="http://ns.adobe.com/xap/1.0/"><xmp:ModifyDate>2026-01-01T00:00:00Z</xmp:ModifyDate></rdf:Description>
</rdf:RDF></x:xmpmeta>
${PACKET_END}`

const WITH_ATTRIBUTES = `${PACKET_START}
<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
<rdf:Description rdf:about="" xmlns:pdf="http://ns.adobe.com/pdf/1.3/" pdf:Producer='GPL' pdf:Keywords='old'/>
</rdf:RDF></x:xmpmeta>
${PACKET_END}`

const compressed = (context: PDFContext, xmp: string) =>
  context.flateStream(new TextEncoder().encode(xmp), { Type: 'Metadata', Subtype: 'XML' })
const plain = (context: PDFContext, xmp: string) =>
  context.stream(new TextEncoder().encode(xmp), { Type: 'Metadata', Subtype: 'XML' })

async function contract(xmp: string | null, written: typeof plain = plain): Promise<Uint8Array> {
  const document = await PDFDocument.create()
  document.addPage([200, 200])
  document.getInfoDict().set(PDFName.of('Title'), document.context.obj('old'))
  if (xmp !== null) {
    const stream: PDFStream = written(document.context, xmp)
    document.catalog.set(METADATA, document.context.register(stream))
  }
  return document.save()
}

async function changed(bytes: Uint8Array, metadata: MetadataInput): Promise<PDFDocument> {
  const saved = await applySaveRequest(bytes, {
    path: '',
    markups: [],
    drawings: [],
    stamps: [],
    formValues: [],
    metadata,
  })
  return PDFDocument.load(saved.bytes, { updateMetadata: false })
}

const metadataStreams = (document: PDFDocument): string[] =>
  document.context
    .enumerateIndirectObjects()
    .map(([, object]) => object as PDFRawStream)
    .filter(({ dict }) => dict?.get(PDFName.of('Subtype')) === PDFName.of('XML'))
    .map((stream) =>
      new TextDecoder('utf-8', { ignoreBOM: true }).decode(decodePDFRawStream(stream).decode()),
    )

describe('GenOffice alone (docs/upstream.md says what to remove when it fails)', () => {
  test('leaves the old title in the metadata that other programs read first', async () => {
    const document = await changed(await contract(OF_LIBREOFFICE), { title: '최종본' })
    expect(document.getTitle()).toBe('최종본')
    expect(metadataStreams(document)).toEqual([OF_LIBREOFFICE])
  })
})

describe('the properties of a document', () => {
  beforeAll(() => {
    vi.useFakeTimers({ now: new Date('2027-02-03T04:05:06Z'), toFake: ['Date'] })
    changePropertiesInXmpToo()
    return () => vi.useRealTimers()
  })

  test.each([
    ['plain', plain],
    ['compressed', compressed],
  ])('are changed at both places that name them, %s', async (_, written) => {
    const document = await changed(await contract(OF_LIBREOFFICE, written), {
      title: '최종본 <A&B> $&',
      author: '홍길동',
      subject: '새 용역',
      keywords: '계약, 최종',
    })
    expect(document.getTitle()).toBe('최종본 <A&B> $&')
    const li = (text: string) => `<rdf:li xml:lang="x-default">${text}</rdf:li>`
    expect(metadataStreams(document)).toEqual([
      OF_LIBREOFFICE.replace(
        /<dc:title>[^]*<\/dc:title>/,
        () => `<dc:title><rdf:Alt>${li('최종본 &#60;A&#38;B&#62; $&#38;')}</rdf:Alt></dc:title>`,
      )
        .replace('한빛상사', '홍길동')
        .replace('>용역<', '>새 용역<')
        .replace('<rdf:li>계약</rdf:li>', '<rdf:li>계약</rdf:li><rdf:li>최종</rdf:li>')
        .replace('<pdf:Keywords>계약<', `<pdf:Keywords>${document.getKeywords()}<`)
        .replace('2026-01-01T00:00:00Z', '2027-02-03T04:05:06.000Z'),
    ])
  })

  test('that were not changed stay as they were', async () => {
    const document = await changed(await contract(OF_LIBREOFFICE), { title: '최종본' })
    expect(metadataStreams(document)).toEqual([
      OF_LIBREOFFICE.replace(/<dc:title>[^]*<\/dc:title>/, (title) =>
        title.replace(/\n */g, '').replace('초안', '최종본'),
      ).replace('2026-01-01T00:00:00Z', '2027-02-03T04:05:06.000Z'),
    ])
  })

  test('that only the metadata names stay when the dialog sends them empty', async () => {
    const sent = { title: '최종본', author: '', subject: '', keywords: '' }
    const [metadata] = metadataStreams(await changed(await contract(OF_LIBREOFFICE), sent))
    expect(metadata).toContain('최종본')
    for (const kept of ['한빛상사', '>용역<', '<rdf:li>계약<', '<pdf:Keywords>계약<'])
      expect(metadata).toContain(kept)
  })

  test('that name keywords with an empty one between them stay when the title is changed', async () => {
    const before = await PDFDocument.load(await contract(OF_LIBREOFFICE))
    before.getInfoDict().set(PDFName.of('Keywords'), PDFString.of('a,, b'))
    const document = await changed(await before.save(), { title: 'new', keywords: 'a,, b' })
    expect(metadataStreams(document)[0]).toContain('<pdf:Keywords>계약<')
  })

  test('are changed although the old ones cannot be read', async () => {
    const before = await PDFDocument.load(await contract(OF_LIBREOFFICE))
    const unreadable = PDFInvalidObject.of(Buffer.from('<< /Title --5 >>'))
    before.context.trailerInfo.Info = before.context.register(unreadable)
    const document = await changed(await before.save(), { title: '최종본' })
    expect(document.getTitle()).toBe('최종본')
  })

  test('are changed where the metadata writes them as attributes', async () => {
    const document = await changed(await contract(WITH_ATTRIBUTES), { keywords: 'new "one"' })
    expect(metadataStreams(document)).toEqual([
      WITH_ATTRIBUTES.replace("'old'", '"new &#34;one&#34;"'),
    ])
  })

  test('keep the metadata readable for XML', async () => {
    const DC = ' xmlns:dc="http://purl.org/dc/elements/1.1/"'
    const own = OF_LIBREOFFICE.replace(DC, '').replace('<dc:title>', `<dc:title${DC}>`)
    const document = await changed(await contract(own), { title: 'a\u000bb\u{1F4C4}' })
    expect(metadataStreams(document)[0]).toContain(
      `<dc:title${DC}><rdf:Alt><rdf:li xml:lang="x-default">ab\u{1F4C4}</rdf:li></rdf:Alt></dc:title>`,
    )
  })

  test('are changed although the metadata is damaged', async () => {
    const damaged: typeof plain = (context) =>
      context.stream('not compressed', { Subtype: 'XML', Filter: 'FlateDecode' })
    const document = await changed(await contract(OF_LIBREOFFICE, damaged), { title: '최종본' })
    expect(document.getTitle()).toBe('최종본')
  })

  test('of a file without such metadata are changed too', async () => {
    const document = await changed(await contract(null), { title: '최종본' })
    expect(document.getTitle()).toBe('최종본')
    expect(metadataStreams(document)).toEqual([])
  })
})
