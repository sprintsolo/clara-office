import {
  PDFBool,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFRawStream,
  PDFStream,
  decodePDFRawStream,
} from 'pdf-lib'

const contentOf = (stream: PDFStream) =>
  Buffer.from(
    stream instanceof PDFRawStream ? decodePDFRawStream(stream).decode() : stream.getContents(),
  ).toString('latin1')

function lettersOf(font: PDFDict): Map<string, string> {
  const letters = new Map<string, string>()
  const map = contentOf(font.lookup(PDFName.of('ToUnicode'), PDFStream))
  for (const [, code, letter] of map.matchAll(/<(\w{4})> <(\w+)>/g))
    letters.set(code!.toLowerCase(), Buffer.from(letter!, 'hex').swap16().toString('utf16le'))
  return letters
}

async function drawn(bytes: Uint8Array, name: string) {
  const document = await PDFDocument.load(bytes)
  const [widget] = document.getForm().getField(name).acroField.getWidgets()
  const appearance = widget!.getAppearances()?.normal
  if (!(appearance instanceof PDFStream)) return null
  return { appearance, content: contentOf(appearance) }
}

/** The lines that a program shows which draws what the file has for a field and has no font of its own. */
export async function linesIn(bytes: Uint8Array, name: string): Promise<string[]> {
  const field = await drawn(bytes, name)
  if (!field) return []
  const { appearance, content } = field
  const fonts = appearance.dict
    .lookup(PDFName.of('Resources'), PDFDict)
    .lookup(PDFName.of('Font'), PDFDict)
  const font = fonts.lookup(PDFName.of(/\/(\S+) [\d.]+ Tf/.exec(content)![1]!), PDFDict)
  const isEmbedded = font.has(PDFName.of('ToUnicode'))
  const letters = isEmbedded ? lettersOf(font) : undefined
  return [...content.matchAll(/<(\w*)> Tj/g)].map(([, codes]) =>
    letters
      ? codes!.replace(/\w{4}/g, (code) => letters.get(code.toLowerCase()) ?? '□')
      : Buffer.from(codes!, 'hex').toString('latin1'),
  )
}

/** How far its last line stands above the lower edge of what is shown of a field, in sizes of its letters. */
export async function roomBelowText(bytes: Uint8Array, name: string): Promise<number> {
  const { content } = (await drawn(bytes, name))!
  const corners = content.split('\nW\n')[0]!.split('\n').slice(-5, -1)
  const edges = corners.map((corner) => Number(corner.split(' ')[1]))
  const lines = [...content.matchAll(/(-?[\d.]+) Tm/g)].map(([, y]) => Number(y))
  const size = Number(/([\d.]+) Tf/.exec(content)![1])
  return (Math.min(...lines) - Math.min(...edges)) / size
}

export const asksForAppearances = async (bytes: Uint8Array) =>
  (await PDFDocument.load(bytes)).getForm().acroForm.dict.lookup(PDFName.of('NeedAppearances')) ===
  PDFBool.True
