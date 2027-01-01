import {
  PDFArray,
  PDFDict,
  PDFName,
  PDFNumber,
  PDFRawStream,
  type PDFObject,
  type PDFPage,
} from 'pdf-lib'

const [RESOURCES, PATTERN, MATRIX] = ['Resources', 'Pattern', 'Matrix'].map((name) =>
  PDFName.of(name),
) as [PDFName, PDFName, PDFName]
const AS_IT_IS = [1, 0, 0, 1, 0, 0]

function scaled(pattern: PDFObject | undefined, scale: number): PDFObject | undefined {
  const isStream = pattern instanceof PDFRawStream
  const dict = isStream ? pattern.dict : pattern
  if (!(dict instanceof PDFDict)) return pattern
  const matrix = dict.lookup(MATRIX)
  const numbers =
    matrix instanceof PDFArray
      ? matrix.asArray().map((_, index) => matrix.lookup(index, PDFNumber).asNumber())
      : AS_IT_IS
  const own = dict.clone()
  own.set(MATRIX, dict.context.obj(numbers.map((number) => number * scale)))
  return isStream ? PDFRawStream.of(own, pattern.contents) : own
}

/** A pattern lies on the page itself, and does not grow with what is drawn on it (ISO 32000-2, 8.7.2). */
export function scalePatternsOf({ node, doc: { context } }: PDFPage, scale: number): void {
  const resources = node.Resources()
  const patterns = resources?.lookup(PATTERN)
  if (!resources || !(patterns instanceof PDFDict)) return
  const own = context.obj({}) as PDFDict
  for (const [name] of patterns.entries()) {
    const pattern = scaled(patterns.lookup(name), scale)
    if (pattern) own.set(name, context.register(pattern))
  }
  const resourcesOfPage = resources.clone()
  resourcesOfPage.set(PATTERN, own)
  node.set(RESOURCES, resourcesOfPage)
}
