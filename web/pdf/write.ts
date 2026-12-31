import { PDFDict, type PDFDocument } from 'pdf-lib'

const VERSION = /^%PDF-(\d\.\d)/

export const versionOf = ({ context }: PDFDocument): string | undefined =>
  VERSION.exec(String(context.header))?.[1]

/** Writes the file in the way of its source: with packed objects or without, and of its version. */
export async function writeLike(
  source: Uint8Array,
  document: PDFDocument,
  version = versionOf(document),
): Promise<Uint8Array> {
  const { context } = document
  const { trailerInfo } = context
  if (trailerInfo.Info instanceof PDFDict) trailerInfo.Info = context.register(trailerInfo.Info)
  const hasPackedObjects = Buffer.from(source.buffer, source.byteOffset, source.length).includes(
    '/ObjStm',
  )
  const written = await document.save({
    useObjectStreams: hasPackedObjects,
    updateFieldAppearances: false,
    addDefaultPage: false,
    objectsPerTick: Infinity,
  })
  /** pdf-lib writes that each file is of version 1.7. */
  if (version) written.set(Buffer.from(`%PDF-${version}`))
  return written
}
