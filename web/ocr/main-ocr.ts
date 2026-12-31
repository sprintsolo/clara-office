import type { PdfOcrLine } from '../../apps/pdf/src/shared/ipc'
import type { Box } from './recognition'
import { recognize } from './recognizer'

const sidesOf = ({ x0, y0, x1, y1 }: Box): [number, number, number, number] => [x0, y0, x1, y1]

/** GenOffice asks a program of the operating system, which answers at once. */
export async function ocrPagePng(png: string): Promise<PdfOcrLine[]> {
  const { lines } = await recognize(new Blob([Buffer.from(png, 'base64')]), 'seen')
  return lines.map(({ text, confidence, box, chars }) => ({
    text,
    confidence,
    box: sidesOf(box),
    chars: chars.map((char) => ({ text: char.text, box: sidesOf(char.box) })),
  }))
}
