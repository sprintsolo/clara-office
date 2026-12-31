import { readFileSync } from 'node:fs'
import { crc32, deflateSync } from 'node:zlib'
import { strFromU8, unzipSync } from 'fflate'
import { PDFDocument } from 'pdf-lib'

/** Pictures of pages, and the words that web/tests/samples/make_scans.py drew on them. */
const FOLDER = new URL('samples/ocr/', import.meta.url)
export const WIDTH = 595

export interface DrawnWord {
  text: string
  /** In points from the top left of the page. */
  left: number
  top: number
  right: number
  bottom: number
}

const pictureOf = (name: string) => readFileSync(new URL(`${name}.png`, FOLDER))
const widthInPixels = (png: Buffer) => png.readUInt32BE(16)

export function linesOn(name: string): DrawnWord[][] {
  const scale = WIDTH / widthInPixels(pictureOf(name))
  const lines: DrawnWord[][] = []
  for (const row of readFileSync(new URL('words.tsv', FOLDER), 'utf8').trimEnd().split('\n')) {
    const [page, line, text, ...edges] = row.split('\t')
    if (page !== name) continue
    const [left, top, right, bottom] = edges.map((edge) => Number(edge) * scale)
    ;(lines[Number(line)] ??= []).push({
      text: text!,
      left: left!,
      top: top!,
      right: right!,
      bottom: bottom!,
    })
  }
  return lines
}

export async function scanOf(...pictures: (string | Buffer)[]): Promise<Buffer<ArrayBuffer>> {
  const document = await PDFDocument.create()
  for (const picture of pictures) {
    const image = await document.embedPng(
      typeof picture === 'string' ? pictureOf(picture) : picture,
    )
    const { width, height } = image.scale(WIDTH / image.width)
    document.addPage([width, height]).drawImage(image, { x: 0, y: 0, width, height })
  }
  return Buffer.from(await document.save())
}

/** Hills under an evening sky, with the grain of a camera. */
export function photograph(): Buffer {
  const [width, height] = [900, 1200]
  const rows = Buffer.alloc((width * 3 + 1) * height)
  let seed = 7
  const grain = () => ((seed = (seed * 16807) % 2147483647) % 24) - 12
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const hill = 700 + 90 * Math.sin(x / 140) + 40 * Math.sin(x / 37)
      const color =
        y > hill ? [38, 70 + (y - hill) / 9, 42] : [210 - y / 8, 120 + y / 12, 60 + y / 7]
      color.forEach((level, at) => {
        rows[y * (width * 3 + 1) + 1 + x * 3 + at] = Math.max(0, Math.min(255, level + grain()))
      })
    }
  }
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data])
    const [length, check] = [Buffer.alloc(4), Buffer.alloc(4)]
    length.writeUInt32BE(data.length)
    check.writeUInt32BE(crc32(body))
    return Buffer.concat([length, body, check])
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width, 0)
  header.writeUInt32BE(height, 4)
  header.set([8, 2], 8)
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(rows)),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

/** The texts of the cells, for each row of each table. */
export function tablesIn(docx: Uint8Array): string[][][] {
  const markup = strFromU8(unzipSync(docx)['word/document.xml']!)
  const partsOf = (whole: string, tag: string) =>
    whole.match(new RegExp(`<w:${tag}[ >].*?</w:${tag}>`, 'gs')) ?? []
  return partsOf(markup, 'tbl').map((table) =>
    partsOf(table, 'tr').map((row) =>
      partsOf(row, 'tc').map((cell) => cell.replace(/<[^>]+>/g, '')),
    ),
  )
}
