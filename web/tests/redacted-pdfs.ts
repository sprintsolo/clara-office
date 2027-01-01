import {
  decodePDFRawStream,
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFRawStream,
  PDFString,
  type PDFObject,
} from 'pdf-lib'
import { expect } from 'vitest'
import { pdfOf, stream, text } from '../library/files/tests/pdfs'
import { LeftoverError, redactForGood, type Area, type RedactOptions } from '../pdf/redact'
import { trueTypeOf } from './small-fonts'

export const NAME = 'Harriet Blackwood'
export const ON_FIRST_PAGE: Area = { page: 0, rect: [98, 196, 202, 212] }

export const REFUSE: RedactOptions = { elsewhere: 'refuse', unreadableFiles: 'refuse' }

export async function refusalOf(
  file: Uint8Array,
  areas: readonly Area[],
  options = REFUSE,
): Promise<LeftoverError> {
  const refusal = await redactForGood(file, areas, options).then(
    () => undefined,
    (error: unknown) => error,
  )
  expect(refusal).toBeInstanceOf(LeftoverError)
  return refusal as LeftoverError
}

const latin = (bytes: Uint8Array) => Buffer.from(bytes).toString('latin1')
const inUtf16 = (words: string) => `<feff${Buffer.from(words, 'utf16le').swap16().toString('hex')}>`

export async function everythingIn(file: Uint8Array): Promise<string> {
  const { context } = await PDFDocument.load(file, { updateMetadata: false })
  const said: string[] = []
  const left: (PDFObject | undefined)[] = [
    ...context.enumerateIndirectObjects().map(([, object]) => object),
    context.trailerInfo.Info,
  ]
  while (left.length > 0) {
    const next = left.pop()
    if (next instanceof PDFString || next instanceof PDFHexString || next instanceof PDFName)
      said.push(next.decodeText())
    if (next instanceof PDFArray) left.push(...next.asArray())
    const dict = next instanceof PDFRawStream ? next.dict : next
    if (dict instanceof PDFDict) left.push(...dict.entries().flat())
    if (!(next instanceof PDFRawStream)) continue
    const bytes = decodePDFRawStream(next).decode()
    said.push(latin(bytes), new TextDecoder('utf-16be').decode(bytes))
  }
  return said.join('\n')
}

export async function changedWith(
  file: Uint8Array,
  change: (document: PDFDocument) => void,
): Promise<Uint8Array> {
  const document = await PDFDocument.load(file, { updateMetadata: false })
  change(document)
  return document.save({ useObjectStreams: false, updateFieldAppearances: false })
}

const GLYPHS = [...new Set(`${NAME} in May`)]
const codesOf = (words: string) =>
  [...words].map((letter) => (GLYPHS.indexOf(letter) + 1).toString(16).padStart(4, '0')).join('')

export const inGlyphs = (words: string, x: number, y: number) =>
  `BT /G 12 Tf ${x} ${y} Td <${codesOf(words)}> Tj ET\n`
export const GLYPHS_OF_NAME = new RegExp(codesOf(NAME), 'i')

export function glyphFont(
  first: number,
  { map = 'right', space = ' ' }: { map?: string; space?: string } = {},
) {
  const program = trueTypeOf(
    GLYPHS.map((letter, index) => ({
      name: `g${index + 1}`,
      code: 0xe000 + index,
      unicode: letter.charCodeAt(0),
      width: 500,
      box: letter === ' ' ? [0, 0, 0, 0] : [50, 0, 400, 700],
    })),
  )
  const letters = GLYPHS.map(
    (letter) =>
      `<${codesOf(letter)}> <${letter.replace(' ', space).charCodeAt(0).toString(16).padStart(4, '0')}>`,
  )
  const count = map === 'right' ? letters.length : 1
  return [
    `<< /Type /Font /Subtype /Type0 /BaseFont /AAAAAA+G /Encoding /Identity-H /DescendantFonts [${first + 1} 0 R] /ToUnicode ${first + 4} 0 R >>`,
    `<< /Type /Font /Subtype /CIDFontType2 /BaseFont /AAAAAA+G /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /DW 500 /CIDToGIDMap /Identity /FontDescriptor ${first + 2} 0 R >>`,
    `<< /Type /FontDescriptor /FontName /AAAAAA+G /Flags 4 /FontBBox [0 0 1000 1000] /ItalicAngle 0 /Ascent 900 /Descent 0 /CapHeight 700 /StemV 80 /FontFile2 ${first + 3} 0 R >>`,
    stream(program),
    stream(`/CIDInit /ProcSet findresource begin 12 dict begin begincmap
/CMapName /Letters def /CMapType 2 def
1 begincodespacerange <0000> <ffff> endcodespacerange
${count} beginbfchar
${letters.join('\n')}
endbfchar
endcmap CMapName currentdict /CMap defineresource pop end end`),
  ]
}

const XMP = `<?xpacket begin="" id="W5M0MpCehiHzreSzNTczkc9d"?><x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
<rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:pdf="http://ns.adobe.com/pdf/1.3/" pdf:Keywords="pay, ${NAME}">
<dc:title><rdf:Alt><rdf:li xml:lang="x-default">Letter to Harriet&#32;Blackwood</rdf:li></rdf:Alt></dc:title><dc:format>application/pdf</dc:format>
</rdf:Description></rdf:RDF></x:xmpmeta><?xpacket end="w"?>`

const annotation = (kind: string, rect: string, more: string) =>
  `<< /Type /Annot /Subtype /${kind} /Rect [${rect}] /F 4 ${more} >>`

export function named(): Promise<Uint8Array> {
  const file = pdfOf(
    [
      {
        drawing: `${text('Paid to', 20, 200)}${text(NAME, 100, 200)}${text('in May, 48,500 won.', 210, 200)}`,
        entries:
          '/Annots [102 0 R 103 0 R 104 0 R 105 0 R 106 0 R 107 0 R 108 0 R 123 0 R] /StructParents 0',
      },
      {
        drawing: `/Span << /Alt (${NAME}) >> BDC ${text('Second page', 20, 200)} EMC`,
        entries: `/PieceInfo << /Tool << /Private (${NAME}) >> >> /AA << /O << /S /JavaScript /JS (app.alert\\("${NAME}"\\)) >> >>`,
      },
    ],
    [
      '<< /Type /Outlines /First 101 0 R /Last 101 0 R /Count 1 >>',
      `<< /Title ${inUtf16(`About ${NAME}`)} /Parent 100 0 R /Dest (${NAME}) >>`,
      annotation(
        'Link',
        '20 20 60 32',
        '/A << /S /URI /URI (https://a.example/harriet-blackwood) >>',
      ),
      annotation('Link', '80 20 120 32', '/Dest /Harriet-Blackwood'),
      annotation(
        'Text',
        '200 20 220 40',
        `/Contents (Ask ${NAME}) /RC (<body><p>Ask Harriet <b>Black</b>wood</p></body>) /T (HR)`,
      ),
      annotation('Text', '110 198 125 210', '/Contents (Covered note) /Popup 107 0 R'),
      annotation('Text', '300 20 320 40', '/IRT 105 0 R /Contents (An answer to the covered note)'),
      annotation('Popup', '300 60 380 90', '/Parent 105 0 R'),
      annotation(
        'Widget',
        '20 100 180 120',
        `/FT /Tx /T (owner ${NAME}) /V (${NAME}) /DV (${NAME}) /TU (Such as ${NAME}) /F 2 /AP << /N 110 0 R >>`,
      ),
      `<< /Type /Filespec /F (harriet-blackwood.csv) /UF (harriet-blackwood.csv) /EF << /F 111 0 R >> >>`,
      stream(
        text(NAME, 0, 0),
        '/Type /XObject /Subtype /Form /BBox [0 0 160 20] /Resources << /Font << /F 113 0 R >> >>',
      ),
      stream('item;price\npaper;12', '/Type /EmbeddedFile'),
      stream(XMP, '/Type /Metadata /Subtype /XML'),
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
      '<< /Type /StructTreeRoot /K [115 0 R] /IDTree << /Names [(Harriet Blackwood 1) 115 0 R] >> /RoleMap << /Harriet /P >> >>',
      `<< /Type /StructElem /S /Harriet /P 114 0 R /ID (Harriet Blackwood 1) /Alt (Portrait of ${NAME}) /E (${NAME}) /T (${NAME}) /K [116 0 R] >>`,
      '<< /Type /OBJR /Obj 105 0 R /Pg 3 0 R >>',
      `<< /Type /OCG /Name (Copy for ${NAME}) >>`,
      '<< /Type /Filespec /F (pay.csv) /UF (pay.csv) /EF << /F 119 0 R >> >>',
      stream(`name;pay\n${NAME};48500`, '/Type /EmbeddedFile'),
      stream(`console.println("${NAME}")`),
      `<< /S /JavaScript /JS 120 0 R >>`,
      '<< /Type /Filespec /F (letter.txt) /UF (letter.txt) /EF << /F 119 0 R >> >>',
      annotation('FileAttachment', '340 20 360 40', '/FS 122 0 R /Contents (A letter)'),
    ],
    `/Outlines 100 0 R /AcroForm << /Fields [108 0 R] /DA (/F 12 Tf 0 g) >> /Metadata 112 0 R /StructTreeRoot 114 0 R
     /Dests << /Harriet-Blackwood [5 0 R /Fit] >> /OCProperties << /OCGs [117 0 R] /D << /Order [117 0 R] >> >>
     /PageLabels << /Nums [0 << /S /D /P (Blackwood ) >>] >>
     /Names << /Dests << /Names [(A page) [3 0 R /Fit] (${NAME}) [5 0 R /Fit]] >> /JavaScript << /Names [(start) 121 0 R] >>
       /EmbeddedFiles << /Names [(harriet-blackwood.csv) 109 0 R (pay.csv) 118 0 R] >> >>`,
  )
  return changedWith(file, (document) => {
    document.setTitle(`Letter to ${NAME}`)
    document.setSubject('Payment')
    const info = document.context.lookup(document.context.trailerInfo.Info, PDFDict)
    info.set(PDFName.of('HarrietBlackwood'), PDFString.of('yes'))
  })
}
