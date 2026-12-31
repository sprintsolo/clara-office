import {
  PDFDict,
  PDFNumber,
  PDFPageLeaf,
  PDFPageTree,
  type PDFDocument,
  type PDFRef,
} from 'pdf-lib'
import { name, withParents } from './objects'

export const pageAt = ({ context }: PDFDocument, ref: PDFRef) => context.lookup(ref, PDFDict)

const INHERITED = ['Resources', 'MediaBox', 'CropBox', 'Rotate'].map(name)

/** A page takes these from the tree of pages. */
export function keepInheritedOn(document: PDFDocument, pages: Iterable<PDFRef>): void {
  for (const ref of pages) {
    const page = pageAt(document, ref)
    for (const above of withParents(page))
      for (const key of INHERITED) {
        const value = above.get(key)
        if (!value || page.has(key)) continue
        const shared = value instanceof PDFDict ? document.context.register(value) : value
        above.set(key, shared)
        page.set(key, shared)
      }
  }
}

/** Programs that join files leave copies of pages there to which only links lead. */
export function pagesOutside({ context }: PDFDocument, pages: readonly PDFRef[]): PDFRef[] {
  const listed = new Set(pages)
  return context
    .enumerateIndirectObjects()
    .flatMap(([ref, object]) => (object instanceof PDFPageLeaf && !listed.has(ref) ? [ref] : []))
}

export function writePages(document: PDFDocument, pages: readonly PDFRef[]): void {
  const { catalog, context } = document
  const tree = PDFPageTree.withContext(context)
  const ref = context.register(tree)
  tree.set(name('Kids'), context.obj([...pages]))
  tree.set(name('Count'), PDFNumber.of(pages.length))
  for (const page of pages) pageAt(document, page).set(name('Parent'), ref)
  catalog.set(name('Pages'), ref)
}

/** The tree of pages can have one page in several places. */
export function separatePagesOf(document: PDFDocument): PDFRef[] {
  const { catalog, context } = document
  const pages = new Set<PDFRef>()
  let hasCopies = false
  catalog.Pages().traverse((node, ref) => {
    if (node instanceof PDFPageTree) return
    if (!(node instanceof PDFPageLeaf)) throw new Error('A page of the file can not be read.')
    const isCopy = pages.has(ref)
    hasCopies ||= isCopy
    pages.add(isCopy ? context.register(node.clone()) : ref)
  })
  if (hasCopies) {
    keepInheritedOn(document, pages)
    writePages(document, [...pages])
  }
  return [...pages]
}
