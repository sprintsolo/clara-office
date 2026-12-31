import { deflateSync } from 'node:zlib'

type PageGiven = {
  /** The operators that draw the page. */
  drawing?: string | Buffer
  size?: readonly [width: number, height: number]
  /** More entries of the page, which can name objects of `more` from 100 on. */
  entries?: string
  resources?: string
  fonts?: string
}

const stream = (data: string | Buffer, entries = '') => {
  const packed = deflateSync(data)
  return Buffer.concat([
    Buffer.from(`<< /Length ${packed.length} /Filter /FlateDecode ${entries} >>\nstream\n`),
    packed,
    Buffer.from('\nendstream'),
  ])
}

/** A PDF as short as it can be, with Helvetica as /F. The objects of `more` count from 100. */
export function pdfOf(pages: readonly PageGiven[], more: readonly (string | Buffer)[] = []) {
  const numbers = pages.map((_, index) => 3 + index * 2)
  const objects = new Map<number, string | Buffer>([
    [1, '<< /Type /Catalog /Pages 2 0 R >>'],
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

/** A black picture as large as the page. It is small in the file and needs its full size here. */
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

/** Text in a font that only has a name, as old programs write Korean. The codes are of UTF-16. */
export const inFontWithoutFile = (words: string, font: string, order: string, encoding: string) =>
  pdfOf(
    [{ drawing: `BT /Named 40 Tf 20 100 Td <${utf16Of(words)}> Tj ET`, fonts: '/Named 100 0 R' }],
    [
      `<< /Type /Font /Subtype /Type0 /BaseFont /${font} /Encoding /${encoding} /DescendantFonts [101 0 R] >>`,
      `<< /Type /Font /Subtype /CIDFontType0 /BaseFont /${font} /DW 1000 /FontDescriptor 102 0 R /CIDSystemInfo << /Registry (Adobe) /Ordering (${order}) /Supplement 1 >> >>`,
      `<< /Type /FontDescriptor /FontName /${font} /Flags 6 /FontBBox [0 -200 1000 900] /ItalicAngle 0 /Ascent 880 /Descent -120 /CapHeight 880 /StemV 80 >>`,
    ],
  )
const utf16Of = (words: string) => Buffer.from(words, 'utf16le').swap16().toString('hex')
