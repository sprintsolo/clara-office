import { deflateSync } from 'node:zlib'
import { PDFDict, PDFDocument, PDFName, PDFRawStream, PDFString } from 'pdf-lib'
import { describe, expect, test } from 'vitest'
import { pdfOf, stream, text } from '../library/files/tests/pdfs'
import { redactForGood } from '../pdf/redact'
import { fontOf, tablesOf } from '../pdf/redact/fonts/sfnt'
import { changedWith, everythingIn, NAME, ON_FIRST_PAGE, REFUSE, refusalOf } from './redacted-pdfs'
import { cffOf, trueTypeOf, type1Of } from './small-fonts'

const packed = (data: Buffer, entries: string) =>
  Buffer.concat([
    Buffer.from(`<< /Length ${data.length} ${entries} >>\nstream\n`),
    data,
    Buffer.from('\nendstream'),
  ])

const objectsOf = async (file: Uint8Array) =>
  (await PDFDocument.load(file, { updateMetadata: false })).context
    .enumerateIndirectObjects()
    .map(([, object]) => object)

const JPEG = Buffer.from(
  '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAFA3PEY8MlBGQUZaVVBfeMiCeG5uePWvuZHI////////////////////////////////////////////////////wAALCAAIAAgBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAAAf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AH//Z',
  'base64',
)
const [START_OF_JPEG, END_OF_HEADER] = [2, 20]
const sized = (size: number, ...parts: Buffer[]) => {
  const length = Buffer.alloc(size)
  length.writeUIntBE(size + Buffer.concat(parts).length, 0, size)
  return Buffer.concat([length, ...parts])
}
const segment = (marker: number, says: Buffer) =>
  Buffer.concat([Buffer.of(0xff, marker), sized(2, says)])
const [EXIF, IPTC, COMMENT] = [0xe1, 0xed, 0xfe]
const jpegWith = (...segments: Buffer[]) =>
  Buffer.concat([
    JPEG.subarray(0, END_OF_HEADER),
    ...segments,
    JPEG.subarray(END_OF_HEADER),
    JPEG.subarray(JPEG.length, START_OF_JPEG),
  ])

describe('what a picture says beside its pixels', () => {
  const withPicture = (picture: Buffer, filter: string) =>
    pdfOf(
      [
        {
          drawing: `${text(NAME, 100, 200)}q 80 0 0 80 20 20 cm /P Do Q\n`,
          resources: '/XObject << /P 100 0 R >>',
        },
      ],
      [
        packed(
          picture,
          `/Type /XObject /Subtype /Image /Width 8 /Height 8 /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter ${filter}`,
        ),
      ],
    )
  const pictureIn = async (file: Uint8Array) => {
    const { dict, contents } = (await objectsOf(file)).find(
      (object) =>
        object instanceof PDFRawStream &&
        object.dict.get(PDFName.of('Subtype')) === PDFName.of('Image'),
    ) as PDFRawStream
    return {
      filter: String(dict.get(PDFName.of('Filter'))),
      contents: Buffer.from(contents).toString('latin1'),
    }
  }
  const leftOf = async (picture: Buffer, filter = '/DCTDecode') =>
    pictureIn((await redactForGood(withPicture(picture, filter), [ON_FIRST_PAGE], REFUSE)).bytes)

  const says = [
    segment(COMMENT, Buffer.from('Artist: Harriet Blackwood')),
    segment(EXIF, Buffer.from('Exif\0\0MM\0*\0\0\0\x08Blackwood\0')),
    segment(EXIF, Buffer.from(`xa\0${NAME}`, 'utf16le')),
    segment(IPTC, Buffer.from('Photoshop 3.0\0\x1c\x02\x50\0\x09Blackwood')),
  ]
  const others = segment(EXIF, Buffer.from('Exif\0\0MM\0*\0\0\0\x08Camera\0'))

  test('goes when it has the name, and the rest of the picture stays', async () => {
    expect((await leftOf(jpegWith(...says, others))).contents).toBe(
      jpegWith(others).toString('latin1'),
    )
  })

  test('is also read in a picture that is packed once more', async () => {
    const left = await leftOf(deflateSync(jpegWith(...says)), '[/FlateDecode /DCTDecode]')
    expect(left).toEqual({ filter: '/DCTDecode', contents: jpegWith().toString('latin1') })
    const same = deflateSync(jpegWith(others))
    expect(await leftOf(same, '[/FlateDecode /DCTDecode]')).toEqual({
      filter: '[ /FlateDecode /DCTDecode ]',
      contents: same.toString('latin1'),
    })
  })

  test('goes from a picture of JPEG 2000 as well', async () => {
    const box = (kind: string, says: Buffer) => sized(4, Buffer.from(kind), says)
    const jpeg2000 = (...more: Buffer[]) =>
      Buffer.concat([
        box('jP  ', Buffer.of(0x0d, 0x0a, 0x87, 0x0a)),
        box('ftyp', Buffer.from('jp2 \0\0\0\0jp2 ')),
        ...more,
        Buffer.concat([Buffer.alloc(4), Buffer.from('jp2c\xff\x4f\xff\x51', 'latin1')]),
      ])
    const others = box('uuid', Buffer.from('0123456789abcdefCamera'))
    const left = await leftOf(
      jpeg2000(box('xml ', Buffer.from(`<by>${NAME}</by>`)), others),
      '/JPXDecode',
    )
    expect(left.contents).toBe(jpeg2000(others).toString('latin1'))
  })
})

test('a signature goes when its certificate has the name', async () => {
  const signedBy = (name: string) => {
    const subject = Buffer.concat([
      Buffer.of(0x30, 0x82, 0x06, 0x03, 0x55, 0x04, 0x03, 0x0c, name.length),
      Buffer.from(name),
      Buffer.alloc(40, 0xa7),
    ])
    return pdfOf(
      [{ drawing: text(NAME, 100, 200), entries: '/Annots [100 0 R]' }],
      [
        '<< /Type /Annot /Subtype /Widget /FT /Sig /T (Signature) /F 132 /Rect [0 0 0 0] /V 101 0 R >>',
        `<< /Type /Sig /Filter /Adobe.PPKLite /SubFilter /adbe.pkcs7.detached /ByteRange [0 10 20 30] /Contents <${subject.toString('hex')}> >>`,
      ],
      '/AcroForm << /SigFlags 3 /Fields [100 0 R] >>',
    )
  }
  const leftOf = async (name: string) => {
    const { bytes, changed } = await redactForGood(signedBy(name), [ON_FIRST_PAGE], REFUSE)
    const field = (await objectsOf(bytes)).find(
      (object) => object instanceof PDFDict && object.has(PDFName.of('FT')),
    ) as PDFDict
    return { isSigned: field.has(PDFName.of('V')), changed }
  }
  expect(await leftOf('H Blackwood')).toEqual({
    isSigned: false,
    changed: [{ before: { field: 'Signature' }, after: { field: 'Signature' } }],
  })
  expect(await leftOf('Somebody')).toEqual({ isSigned: true, changed: [] })
})

describe('the name of a font', () => {
  const LETTERS = [
    { name: 'A', code: 65, unicode: 65, width: 500, box: [40, 0, 401, 700] },
    { name: 'B', code: 66, unicode: 66, width: 600, box: [80, 90, 503, 607] },
  ] as const
  const named = (program: Buffer) =>
    Buffer.from(program.toString('latin1').replaceAll('Letters', 'AcmeSan'), 'latin1')
  const trueType = () => {
    const nameTable = Buffer.concat([
      Buffer.from([0, 0, 0, 1, 0, 18, 0, 3, 0, 1, 4, 9, 0, 1, 0, 14, 0, 0]),
      Buffer.from('AcmeSan', 'utf16le').swap16(),
    ])
    return fontOf(new Map([...tablesOf(trueTypeOf(LETTERS))!, ['name', nameTable]]))
  }
  const fileWith = (subtype: string, program: string, objects: Buffer[]) =>
    pdfOf(
      [
        {
          drawing: `${text('Acme', 100, 200)}BT /Own 40 Tf 20 100 Td (AB) Tj ET\n`,
          fonts: '/Own 100 0 R',
        },
      ],
      [
        `<< /Type /Font /Subtype /${subtype} /BaseFont /AAAAAA+AcmeSan-Bold /FirstChar 65 /LastChar 66 /Widths [500 600] /Encoding /WinAnsiEncoding /FontDescriptor 101 0 R >>`,
        `<< /Type /FontDescriptor /FontName /AAAAAA+AcmeSan-Bold /FontFamily (Acme San) /Flags 32 /FontBBox [0 0 1000 1000] /ItalicAngle 0 /Ascent 1000 /Descent 0 /CapHeight 700 /StemV 80 ${program} >>`,
        ...objects,
      ],
    )
  const ON_ACME = { page: 0, rect: [98, 196, 160, 212] } as const

  test.each([
    ['Type1', 'FontFile', stream(named(type1Of(LETTERS)))],
    ['Type1', 'FontFile3', stream(named(cffOf(LETTERS)), '/Subtype /Type1C')],
    ['TrueType', 'FontFile2', stream(trueType())],
  ])('is changed where the file has the font: %s, %s', async (subtype, key, program) => {
    const file = fileWith(subtype, `/${key} 102 0 R`, [program])
    expect(await everythingIn(file)).toMatch(/A\0?c\0?m\0?e/)
    const { bytes } = await redactForGood(file, [ON_ACME], REFUSE)
    const left = await everythingIn(bytes)
    expect(left).not.toMatch(/Acme/i)
    expect(left).toContain('San-Bold')
  })

  test('is refused where the file has only the name', async () => {
    const { message, places } = await refusalOf(fileWith('Type1', '', []), [ON_ACME])
    expect(message).toMatch(/font/)
    expect(places).toEqual([{ page: 0 }])
  })
})

describe('the metadata of a file', () => {
  const packetWith = (more: string, properties = '') =>
    `<?xpacket begin="" id="W5M0MpCehiHzreSzNTczkc9d"?><x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description rdf:about="" xmlns:xmp="http://ns.adobe.com/xap/1.0/" xmlns:pdfx="http://ns.adobe.com/pdfx/1.3/" xmp:ModifyDate="2020-01-02T10:00:00Z"${properties}><xmp:CreateDate>2020-01-02T10:00:00+09:00</xmp:CreateDate>${more}</rdf:Description></rdf:RDF></x:xmpmeta><?xpacket end="w"?>`
  const redacted = async (removed: string, packet: string) => {
    const file = pdfOf(
      [{ drawing: text(removed, 100, 200) }],
      [packed(Buffer.from(packet), '/Type /Metadata /Subtype /XML')],
      '/Metadata 100 0 R',
    )
    const { bytes, changed } = await redactForGood(
      file,
      [{ page: 0, rect: [98, 196, 300, 212] }],
      REFUSE,
    )
    return { left: await everythingIn(bytes), changed }
  }

  test.each(['Date', 'Description', 'Meta', 'Signed 5 May 2020', 'Adobe 1999'])(
    'stays as it was when only its form has a word that was removed: %s',
    async (removed) => {
      const packet = packetWith('<xmp:CreatorTool>Writer</xmp:CreatorTool>')
      const { left, changed } = await redacted(removed, packet)
      expect(left).toContain(packet)
      expect(changed).toEqual([])
    },
  )

  test('loses the word wherever it is a value', async () => {
    const packet = packetWith(
      '<xmp:CreatorTool>Blackwood 2</xmp:CreatorTool>',
      ' xmp:Label="Harriet"',
    )
    const { left, changed } = await redacted(NAME, packet)
    expect(left).toContain(
      '<xmp:CreatorTool>■■■ 2</xmp:CreatorTool>'.replace('■■■', 'â\x96\xa0'.repeat(3)),
    )
    expect(left).toContain('2020-01-02T10:00:00+09:00')
    expect(changed).toEqual(
      ['Label', 'CreatorTool'].map((property) => ({ before: { property }, after: { property } })),
    )
  })

  test('loses the small pictures of the pages', async () => {
    const page = (number: string, picture: string) =>
      `<rdf:li rdf:parseType="Resource"><xmpTPg:PageNumber xmlns:xmpTPg="http://ns.adobe.com/xap/1.0/t/pg/">${number}</xmpTPg:PageNumber><xmpGImg:image xmlns:xmpGImg="http://ns.adobe.com/xap/1.0/g/img/">${picture}</xmpGImg:image></rdf:li>`
    const pages = `<PageInfo><rdf:Seq>${page('1', '/9j/4AAQSkZJRg')}</rdf:Seq></PageInfo>`
    const { left } = await redacted(NAME, packetWith(pages))
    expect(left).toContain('PageNumber')
    expect(left).not.toContain('4AAQSkZJRg')
  })

  test('goes as a whole when somebody named a property so, and the answer says it', async () => {
    const { left, changed } = await redacted(
      NAME,
      packetWith('<pdfx:Blackwood>yes</pdfx:Blackwood>'),
    )
    expect(left).not.toMatch(/Blackwood|xpacket/)
    expect(changed).toEqual([{ before: { property: 'Metadata' }, after: null }])
  })

  test('has properties with every name that a program gives', async () => {
    const file = await changedWith(pdfOf([{ drawing: text(NAME, 100, 200) }]), (document) => {
      document.setTitle('Letter')
      const info = document.context.lookup(document.context.trailerInfo.Info, PDFDict)
      for (const key of ['ID', 'Encoding', 'Filter'])
        info.set(PDFName.of(key), PDFString.of(`Blackwood ${key}`))
    })
    const { bytes, changed } = await redactForGood(file, [ON_FIRST_PAGE], REFUSE)
    expect(await everythingIn(bytes)).not.toContain('Blackwood')
    expect(changed).toHaveLength(3)
  })
})
