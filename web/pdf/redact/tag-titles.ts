import { type PDFDict, type PDFDocument, PDFName } from 'pdf-lib'
import { at, dictsIn, isText, name } from '../compose/objects'

const [TITLE, EXPANSION] = [name('T'), name('E')]

const titledTags = (document: PDFDocument): PDFDict[] =>
  [...dictsIn(document)].filter(
    (dict) => at(dict, 'S') instanceof PDFName && dict.has(name('P')) && isText(at(dict, 'T')),
  )

/** PDFium takes the expansion out of the tags of what it removes, and so it tells which tags these are. */
export function writeTitlesAsTexts(document: PDFDocument): void {
  for (const tag of titledTags(document))
    if (!tag.has(EXPANSION)) tag.set(EXPANSION, tag.lookup(TITLE)!)
}

export function dropTitlesOfRemoved(document: PDFDocument): void {
  for (const tag of titledTags(document)) {
    const text = at(tag, 'E')
    if (!text) tag.delete(TITLE)
    else if (text.toString() === tag.lookup(TITLE)!.toString()) tag.delete(EXPANSION)
  }
}
