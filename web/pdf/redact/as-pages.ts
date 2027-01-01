import {
  PDFArray,
  PDFContext,
  PDFRef,
  PDFStream,
  PDFWriter,
  type PDFDict,
  type PDFDocument,
  type PDFObject,
} from 'pdf-lib'
import { dictOf } from '../compose/objects'
import { readContents } from './page-text'
import type { PageText } from './reading'

export type Drawing = {
  contents: PDFObject | undefined
  resources: PDFDict | undefined
  size?: readonly [width: number, height: number]
}
const SIZE = [1000, 1000] as const

function copyParts(from: PDFContext, to: PDFContext, of: readonly PDFObject[]): void {
  const seen = new Set<PDFObject>()
  const left = [...of]
  while (left.length > 0) {
    const next = left.pop()!
    if (!(next instanceof PDFRef)) {
      left.push(...(next instanceof PDFArray ? next.asArray() : (dictOf(next)?.values() ?? [])))
      continue
    }
    if (seen.has(next)) continue
    seen.add(next)
    const part = to.lookup(next) ?? from.lookup(next)
    if (!part) continue
    to.assign(next, part)
    left.push(part)
  }
}

type Draw = (file: PDFContext) => Drawing

export function asPages({ context }: PDFDocument, drawings: readonly Draw[]): Promise<Uint8Array> {
  const file = PDFContext.create()
  file.largestObjectNumber = context.largestObjectNumber
  const pages = file.nextRef()
  const made = drawings.map((draw) => {
    const { contents, resources, size = SIZE } = draw(file)
    return file.obj({
      Type: 'Page',
      Parent: pages,
      MediaBox: [0, 0, ...size],
      Contents: contents instanceof PDFStream ? file.register(contents) : contents,
      Resources: resources,
    })
  })
  file.assign(
    pages,
    file.obj({ Type: 'Pages', Count: made.length, Kids: made.map((page) => file.register(page)) }),
  )
  copyParts(context, file, made)
  file.trailerInfo.Root = file.register(file.obj({ Type: 'Catalog', Pages: pages }))
  return PDFWriter.forContext(file, Infinity).serializeToBuffer()
}

export const readAsPages = async (
  document: PDFDocument,
  drawings: readonly Draw[],
): Promise<PageText[]> => (drawings.length ? readContents(await asPages(document, drawings)) : [])
