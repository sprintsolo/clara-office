import { strToU8, zipSync } from 'fflate'
import { PDFDocument, PDFName } from 'pdf-lib'
import { describe, expect, test } from 'vitest'
import { pdfOf, stream, text } from '../library/files/tests/pdfs'
import { redactForGood } from '../pdf/redact'
import { partsOf } from './pdf-parts'
import { changedWith, everythingIn, NAME, ON_FIRST_PAGE, REFUSE, refusalOf } from './redacted-pdfs'

const IN_BASE64 = Buffer.from(`CN=${NAME} `.repeat(12))
  .toString('base64')
  .replace(/(.{64})/g, '$1\n ')
const INLINE_PICTURE = `q 200 0 0 50 20 100 cm BI /W 8 /H 8 /BPC 8 /CS /G ID ${'0123456789abcdef'.repeat(4)} EI Q`

describe('an attached file', () => {
  const withFile = (name: string, content: string | Buffer, beside?: Buffer) =>
    pdfOf(
      [{ drawing: text(NAME, 100, 200) }],
      [
        `<< /Type /Filespec /F (${name}) /UF (${name}) /EF << /F 101 0 R >> ${beside ? '/RF << /F [(beside) 102 0 R] >>' : ''} >>`,
        stream(content, '/Type /EmbeddedFile'),
        ...(beside ? [stream(beside, '/Type /EmbeddedFile')] : []),
      ],
      `/Names << /EmbeddedFiles << /Names [(${name}) 100 0 R] >> >> /AF [100 0 R]`,
    )
  const PICTURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 1, 2, 3])
  const picture = withFile('scan.png', PICTURE)

  test('that nobody can read is refused, taken out or kept', async () => {
    const { places } = await refusalOf(picture, [ON_FIRST_PAGE])
    expect(places).toEqual([{ attachment: 'scan.png' }])
    const attachmentsWith = async (unreadableFiles: 'drop' | 'keep') => {
      const { bytes } = await redactForGood(picture, [ON_FIRST_PAGE], {
        ...REFUSE,
        unreadableFiles,
      })
      const { catalog } = await PDFDocument.load(bytes)
      return [(await partsOf(bytes)).attachments.length, catalog.has(PDFName.of('AF'))]
    }
    expect(await attachmentsWith('drop')).toEqual([0, false])
    expect(await attachmentsWith('keep')).toEqual([1, true])
  })

  const removedFrom = async (name: string, content: Buffer) =>
    (await redactForGood(withFile(name, content), [ON_FIRST_PAGE], REFUSE)).changed

  test('that is an office file is taken out when a word of it is written in parts', async () => {
    const letter = '<w:p><w:r><w:t>Dear Harriet Black</w:t></w:r><w:r><w:t>wood,</w:t></w:r></w:p>'
    const office = (body: string) =>
      Buffer.from(
        zipSync({
          '[Content_Types].xml': strToU8('<Types/>'),
          'word/document.xml': strToU8(`<w:document><w:body>${body}</w:body></w:document>`),
        }),
      )
    expect(await removedFrom('letter.docx', office(letter))).toEqual([
      { before: { attachment: 'letter.docx' }, after: null },
    ])
    expect(
      await removedFrom('letter.docx', office('<w:p><w:r><w:t>Dear all</w:t></w:r></w:p>')),
    ).toEqual([])
  })

  test('that is plain text is read in the way it was written', async () => {
    const inUtf16 = Buffer.from(`\ufeffFor ${NAME}`, 'utf16le')
    expect(await removedFrom('note.txt', inUtf16)).toHaveLength(1)
    expect(await removedFrom('note.txt', Buffer.from('For everybody'))).toEqual([])
  })

  test('that is a PDF is read like this one', async () => {
    const inner = await changedWith(pdfOf([{ drawing: text('Nothing', 20, 20) }]), (document) =>
      document.setSubject(NAME),
    )
    const { changed } = await redactForGood(
      withFile('inner.pdf', Buffer.from(inner)),
      [ON_FIRST_PAGE],
      REFUSE,
    )
    expect(changed).toEqual([{ before: { attachment: 'inner.pdf' }, after: null }])
  })

  test('that is a PDF is read in each of its versions', async () => {
    const [first, last] = [`Draft for ${NAME}`, 'Nothing'].map((words) =>
      Buffer.from(pdfOf([{ drawing: text(words, 20, 20) }])),
    )
    const added = `4 0 obj\n<< /Length 0 >>\nstream\n\nendstream\nendobj\n`
    const start = first!.length + added.length
    const both = Buffer.concat([
      first!,
      Buffer.from(
        `${added}xref\n4 1\n${String(first!.length).padStart(10, '0')} 00000 n \ntrailer\n<< /Size 5 /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`,
      ),
    ])
    expect(await removedFrom('letter.pdf', both)).toHaveLength(1)
    expect(await removedFrom('letter.pdf', last!)).toEqual([])
  })

  test('that is a PDF is read where its certificate and its unused parts are', async () => {
    const signer = Buffer.concat([Buffer.from([6, 3, 0x55, 4, 3, 0x13, 11]), Buffer.from(NAME)])
    const signed = pdfOf(
      [{ drawing: text('Receipt', 20, 20), entries: '/Annots [100 0 R]' }],
      [
        '<< /Type /Annot /Subtype /Widget /FT /Sig /T (Signature) /F 132 /Rect [0 0 0 0] /V 101 0 R >>',
        `<< /Type /Sig /Filter /Adobe.PPKLite /ByteRange [0 10 20 30] /Contents <${signer.toString('hex')}> >>`,
      ],
      '/AcroForm << /SigFlags 3 /Fields [100 0 R] >>',
    )
    const withUnused = await changedWith(
      pdfOf([{ drawing: text('Seen', 20, 20) }]),
      ({ context }) => context.register(context.flateStream(text(NAME, 20, 20))),
    )
    expect(await removedFrom('receipt.pdf', signed)).toHaveLength(1)
    expect(await removedFrom('draft.pdf', Buffer.from(withUnused))).toHaveLength(1)
  })

  test('that is packed is read with its comment', async () => {
    const packed = Buffer.from(zipSync({ 'a.txt': strToU8('Nothing') }))
    expect(await removedFrom('a.zip', packed)).toEqual([])
    packed.writeUInt16LE(NAME.length, packed.length - 2)
    expect(await removedFrom('a.zip', Buffer.concat([packed, Buffer.from(NAME)]))).toHaveLength(1)
  })

  test('that has a picture beside it is one that nobody can read', async () => {
    const { places } = await refusalOf(withFile('a.txt', 'Nothing', PICTURE), [ON_FIRST_PAGE])
    expect(places).toEqual([{ attachment: 'a.txt' }])
  })

  test.each<[string, string | Buffer]>([
    ['signer.pem', `-----BEGIN CERTIFICATE-----\n ${IN_BASE64}\n-----END CERTIFICATE-----`],
    ['photo.vcf', `BEGIN:VCARD\nPHOTO;ENCODING=b;TYPE=JPEG:${IN_BASE64}\nEND:VCARD`],
    ['scan.pdf', pdfOf([{ drawing: INLINE_PICTURE }])],
    [
      'contact.vcf',
      'BEGIN:VCARD\nN;CHARSET=UTF-8;ENCODING=QUOTED-PRINTABLE:M=C3=BCller\nEND:VCARD',
    ],
    ['mails.csv', 'date,subject\n2027-01-01,=?utf-8?B?SGFycmlldA==?='],
    ['form.fdf', '%FDF-1.2\n1 0 obj << /FDF << /Fields [] >> >> endobj'],
  ])(
    'that packs its words or has pictures is one that nobody can read: %s',
    async (name, content) => {
      const { places } = await refusalOf(withFile(name, content), [ON_FIRST_PAGE])
      expect(places).toEqual([{ attachment: name }])
    },
  )

  test('goes with the comment that holds it, and with the answers to that', async () => {
    const comment = (kind: string, left: number, more: string) =>
      `<< /Type /Annot /Subtype /${kind} /Rect [${left} 20 ${left + 20} 40] /F 4 ${more} >>`
    const file = pdfOf(
      [
        {
          drawing: text(NAME, 100, 200),
          entries: '/Annots [100 0 R 101 0 R 102 0 R 103 0 R 104 0 R]',
        },
      ],
      [
        comment('FileAttachment', 20, '/Contents (See this) /FS 105 0 R'),
        comment('Popup', 40, '/Parent 100 0 R'),
        comment('Text', 60, '/Contents (Is this right?) /IRT 100 0 R'),
        comment('Text', 80, '/Contents (It is) /IRT 102 0 R'),
        comment('Text', 200, '/Contents (Another one)'),
        '<< /Type /Filespec /F (note.txt) /EF << /F 106 0 R >> >>',
        stream(`For ${NAME}`, '/Type /EmbeddedFile'),
      ],
    )
    const { bytes, changed } = await redactForGood(file, [ON_FIRST_PAGE], REFUSE)
    const left = await everythingIn(bytes)
    expect(left).toContain('Another one')
    expect(left).not.toMatch(/See this|Is this right|It is/)
    expect(changed).toEqual([{ before: { page: 0, rect: [20, 20, 40, 40] }, after: null }])
  })
})
