import { deflateSync } from 'node:zlib'
import { PDFDocument } from 'pdf-lib'

type PageGiven = {
  drawing?: string | Buffer
  size?: readonly [width: number, height: number]
  entries?: string
  resources?: string
  fonts?: string
}

export const stream = (data: string | Buffer, entries = '') => {
  const packed = deflateSync(data)
  return Buffer.concat([
    Buffer.from(`<< /Length ${packed.length} /Filter /FlateDecode ${entries} >>\nstream\n`),
    packed,
    Buffer.from('\nendstream'),
  ])
}

export function pdfOf(
  pages: readonly PageGiven[],
  more: readonly (string | Buffer)[] = [],
  catalog = '',
) {
  const numbers = pages.map((_, index) => 3 + index * 2)
  const objects = new Map<number, string | Buffer>([
    [1, `<< /Type /Catalog /Pages 2 0 R ${catalog} >>`],
    [
      2,
      `<< /Type /Pages /Count ${pages.length} /Kids [${numbers.map((number) => `${number} 0 R`).join(' ')}] >>`,
    ],
  ])
  pages.forEach(
    ({ drawing = '', size = [400, 300], entries = '', resources = '', fonts = '' }, index) => {
      const number = numbers[index]!
      const font = '/F << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'
      objects.set(
        number,
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${size.join(' ')}] /Contents ${number + 1} 0 R /Resources << /Font << ${font} ${fonts} >> ${resources} >> ${entries} >>`,
      )
      objects.set(number + 1, stream(drawing))
    },
  )
  more.forEach((object, index) => objects.set(100 + index, object))
  const parts: Buffer[] = [Buffer.from('%PDF-1.7\n')]
  const starts: string[] = []
  let length = parts[0]!.length
  for (const [number, object] of objects) {
    const part = Buffer.concat([
      Buffer.from(`${number} 0 obj\n`),
      Buffer.from(object),
      Buffer.from('\nendobj\n'),
    ])
    starts.push(`${number} 1\n${String(length).padStart(10, '0')} 00000 n \n`)
    parts.push(part)
    length += part.length
  }
  parts.push(
    Buffer.from(
      `xref\n${starts.join('')}trailer\n<< /Size ${100 + more.length} /Root 1 0 R >>\nstartxref\n${length}\n%%EOF\n`,
    ),
  )
  return new Uint8Array(Buffer.concat(parts))
}

export const text = (words: string, x: number, y: number, turned = '1 0 0 1') =>
  `BT /F 12 Tf ${turned} ${x} ${y} Tm (${words}) Tj ET\n`

/** A plan with many short lines, which PDFium keeps one by one. */
export const planOf = (lines: number) =>
  pdfOf([{ drawing: `${text('Site plan', 20, 20)}${'0 0 m 9 9 l S\n'.repeat(lines)}` }])

export const blackPictureOf = (width: number, height: number, size: readonly [number, number]) =>
  pdfOf(
    [
      {
        size,
        drawing: `${size[0]} 0 0 ${size[1]} 0 0 cm /Black Do`,
        resources: '/XObject << /Black 100 0 R >>',
      },
    ],
    [
      stream(
        Buffer.alloc(width * height * 3),
        `/Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceRGB /BitsPerComponent 8`,
      ),
    ],
  )

/** Without `look`, a viewer has to draw the text of the comment. */
export const freeTextOf = (
  words: string,
  { flags = 4, look }: { flags?: number; look?: string } = {},
) =>
  pdfOf(
    [{ entries: '/Annots [100 0 R]' }],
    [
      `<< /Type /Annot /Subtype /FreeText /Rect [20 20 380 60] /F ${flags} /DA (/Helv 12 Tf 0 g) /Contents <feff${utf16Of(words)}> ${look ? '/AP << /N 101 0 R >>' : ''} >>`,
      stream(look ?? '', '/Type /XObject /Subtype /Form /BBox [0 0 360 40]'),
    ],
  )

export const inFontWithoutFile = (words: string, font: string, order: string, encoding: string) =>
  pdfOf(
    [
      {
        drawing: `BT /Named 40 Tf 44 TL 20 100 Td ${words
          .split('\n')
          .map((line) => `<${utf16Of(line)}> Tj T*`)
          .join(' ')} ET`,
        fonts: '/Named 100 0 R',
      },
    ],
    [
      `<< /Type /Font /Subtype /Type0 /BaseFont /${font} /Encoding /${encoding} /DescendantFonts [101 0 R] >>`,
      `<< /Type /Font /Subtype /CIDFontType0 /BaseFont /${font} /DW 1000 /FontDescriptor 102 0 R /CIDSystemInfo << /Registry (Adobe) /Ordering (${order}) /Supplement 1 >> >>`,
      `<< /Type /FontDescriptor /FontName /${font} /Flags 6 /FontBBox [0 -200 1000 900] /ItalicAngle 0 /Ascent 880 /Descent -120 /CapHeight 880 /StemV 80 >>`,
    ],
  )
const utf16Of = (words: string) => Buffer.from(words, 'utf16le').swap16().toString('hex')

/** Two paragraphs that say what they are, for a screen reader. */
export const withTags = (more = '') =>
  pdfOf(
    [
      {
        drawing: `/P << /MCID 0 >> BDC ${text('The first paragraph', 20, 200)} EMC /P << /MCID 1 >> BDC ${text('The second paragraph', 20, 150)} EMC ${more}`,
        entries: '/StructParents 0',
      },
    ],
    [
      '<< /Type /StructTreeRoot /K [101 0 R 102 0 R] /ParentTree << /Nums [0 [101 0 R 102 0 R]] >> >>',
      '<< /Type /StructElem /S /P /P 100 0 R /Pg 3 0 R /K 0 >>',
      '<< /Type /StructElem /S /P /P 100 0 R /Pg 3 0 R /K 1 >>',
    ],
    '/MarkInfo << /Marked true >> /StructTreeRoot 100 0 R',
  )

export const withXfa = ({ makesPages = false } = {}) =>
  pdfOf(
    [{ drawing: text('A form', 20, 200), entries: '/Annots [101 0 R]' }],
    [
      '<< /Fields [101 0 R] /XFA 102 0 R /DA (/Helv 12 Tf 0 g) >>',
      '<< /Type /Annot /Subtype /Widget /FT /Tx /T (name) /V (Kim) /Rect [20 100 200 120] /P 3 0 R >>',
      stream('<xdp:xdp xmlns:xdp="http://ns.adobe.com/xdp/"></xdp:xdp>'),
    ],
    `/AcroForm 100 0 R ${makesPages ? '/NeedsRendering true' : ''}`,
  )

export const onCalibratedGrey = () =>
  pdfOf([
    {
      drawing: `/Grey cs 0.8 sc 20 40 300 100 re f 0 g ${text('Total', 20, 200)}`,
      resources: '/ColorSpace << /Grey [/CalGray << /WhitePoint [0.95 1 1.09] >>] >>',
    },
  ])

const WITH_A_SMALL_DIGIT = '/Ink#e9'
export const withSmallDigitInName = () =>
  pdfOf([
    {
      drawing: `${WITH_A_SMALL_DIGIT} cs 1 scn 20 40 300 100 re f`,
      resources: `/ColorSpace << ${WITH_A_SMALL_DIGIT} [/Separation /Green /DeviceRGB << /FunctionType 2 /Domain [0 1] /C0 [1 1 1] /C1 [0 1 0] /N 1 >>] >>`,
    },
  ])

export const withFormattedNote = () =>
  pdfOf(
    [{ entries: '/Annots [100 0 R 101 0 R]' }],
    [
      '<< /Type /Annot /Subtype /Text /Rect [20 100 40 120] /Contents (Old) /RC (<body><p>Old</p></body>) /Popup 101 0 R /P 3 0 R >>',
      '<< /Type /Annot /Subtype /Popup /Rect [60 100 200 200] /Contents (Old) /Parent 100 0 R /P 3 0 R >>',
    ],
  )

export const rowOfCells = (...cells: string[]) =>
  pdfOf([{ drawing: text(cells.join(' '.repeat(25)), 20, 200) }])

export const withPageNumberInParts = () =>
  pdfOf([
    {
      size: [576, 300],
      drawing: `BT /F 10 Tf 1 0 0 1 493.9 200 Tm (Page ) Tj 1 0 0 1 520 200 Tm (1) Tj ET\n${text('Page', 60, 50)}`,
    },
  ])

export const withGradientFromBlackToWhite = () =>
  pdfOf([
    {
      drawing: '/Pattern cs /Fade scn 20 100 360 100 re f\n',
      resources:
        '/Pattern << /Fade << /PatternType 2 /Shading << /ShadingType 2 /ColorSpace /DeviceGray /Coords [20 0 380 0] /Extend [true true] /Function << /FunctionType 2 /Domain [0 1] /C0 [0] /C1 [1] /N 1 >> >> >> >>',
    },
  ])

type Layers = { onPage?: string; shown?: string; called?: string; usage?: string; entries?: string }
export const withLayers = ({
  onPage = '100 0 R',
  shown = '/OFF [100 0 R]',
  called = 'Own',
  usage = '',
  entries = '',
}: Layers = {}) =>
  pdfOf(
    [
      {
        drawing: `${text('Seen', 20, 200)}/OC /${called} BDC ${text('Hidden', 20, 100)}EMC\n`,
        resources: `/Properties << /${called} ${onPage} >>`,
        entries,
      },
    ],
    [`<< /Type /OCG /Name (Answers) ${usage} >>`, '<< /Type /OCG /Name (Questions) >>'],
    `/OCProperties << /OCGs [100 0 R 101 0 R] /D << /Order [100 0 R 101 0 R] ${shown} >> >>`,
  )

export async function blackPageWithCornerAt500And100(): Promise<Uint8Array> {
  const document = await PDFDocument.load(pdfOf([{ drawing: '0 g 500 100 400 300 re f' }]))
  document.getPage(0).setMediaBox(500, 100, 400, 300)
  return document.save({ useObjectStreams: false })
}
