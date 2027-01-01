import type { PDFDocumentProxy } from 'pdfjs-dist'

const withUnsavedWords = new WeakSet<PDFDocumentProxy>()
export const noteUnsavedWords = (doc: PDFDocumentProxy) => void withUnsavedWords.add(doc)
export const hasUnsavedWords = (doc: PDFDocumentProxy | null) =>
  doc !== null && withUnsavedWords.has(doc)
