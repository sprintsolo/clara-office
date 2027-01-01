import { PDFDict, PDFDocument, PDFName } from 'pdf-lib'
import { at, dictOf, isText, itemsAt, textAt, withParents } from '../../../pdf/compose/objects'

const nameOf = (parts: readonly PDFDict[]) =>
  parts
    .flatMap((part) => textAt(part, 'T') ?? [])
    .reverse()
    .join('.')

/** Joined files can have several fields of one name, and PDFium gives the value of the first for each of them. */
export async function ownValuesOf(
  bytes: Uint8Array,
  field: string,
  pages: ReadonlySet<number>,
): Promise<string[]> {
  const document = await PDFDocument.load(bytes, { updateMetadata: false, parseSpeed: Infinity })
  return document.getPages().flatMap(({ node }, page) =>
    pages.has(page)
      ? itemsAt(node, 'Annots').flatMap((entry) => {
          const parts = withParents(dictOf(document.context.lookup(entry)))
          if (nameOf(parts) !== field) return []
          const value = parts.map((part) => at(part, 'V')).find(Boolean)
          return isText(value) || value instanceof PDFName ? value.decodeText() : ''
        })
      : [],
  )
}
