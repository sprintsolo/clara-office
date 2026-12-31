import { PDFArray, PDFDict, PDFDocument, PDFName, PDFRef, type PDFObject } from 'pdf-lib'
import type { MetadataInput } from '../../../../apps/pdf/src/shared/ipc'
import { setPropertiesAsGiven } from '../../../pdf/properties-in-xmp'
import { dropWhatNothingRefersTo } from '../../../pdf/unreferenced'

const name = (text: string) => PDFName.of(text)
const [ANNOTATIONS, SUBTYPE, RECT] = [name('Annots'), name('Subtype'), name('Rect')]
const [POPUP, PARENT, WIDGET] = [name('Popup'), name('Parent'), name('Widget')]
const WITHOUT_LIMIT = Infinity

const isAnnotation = (object: PDFObject | undefined): object is PDFDict =>
  object instanceof PDFDict &&
  object.has(RECT) &&
  object.has(SUBTYPE) &&
  object.get(SUBTYPE) !== WIDGET

function listsOfAnnotations(document: PDFDocument): PDFArray[] {
  return document.getPages().flatMap(({ node }) => node.lookupMaybe(ANNOTATIONS, PDFArray) ?? [])
}

function dropWindowsWithoutComment(document: PDFDocument, listed: ReadonlySet<PDFObject>): void {
  for (const list of listsOfAnnotations(document))
    for (let index = list.size() - 1; index >= 0; index--) {
      const annotation = document.context.lookup(list.get(index))
      if (!(annotation instanceof PDFDict) || annotation.get(SUBTYPE) !== POPUP) continue
      const parent = annotation.get(PARENT)
      if (parent instanceof PDFRef && !listed.has(parent)) list.remove(index)
    }
}

function dropWhatIsGone(document: PDFDocument): void {
  const { context } = document
  const { trailerInfo } = context
  if (trailerInfo.Info instanceof PDFDict) trailerInfo.Info = context.register(trailerInfo.Info)
  const listed = new Set(listsOfAnnotations(document).flatMap((list) => list.asArray()))
  dropWindowsWithoutComment(document, listed)
  dropWhatNothingRefersTo(document, (ref, object) => isAnnotation(object) && !listed.has(ref))
}

/** The new file does not hold what an edit replaced or deleted. */
export async function writtenWhole(
  appended: Uint8Array,
  properties: MetadataInput | undefined,
): Promise<Uint8Array> {
  const document = await PDFDocument.load(appended, {
    updateMetadata: false,
    parseSpeed: WITHOUT_LIMIT,
  })
  if (properties) setPropertiesAsGiven(document, properties)
  dropWhatIsGone(document)
  return document.save({
    useObjectStreams: true,
    updateFieldAppearances: false,
    objectsPerTick: WITHOUT_LIMIT,
  })
}
