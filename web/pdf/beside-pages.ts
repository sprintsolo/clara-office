import { PDFDict, PDFDocument, PDFName, PDFNull, PDFStream } from 'pdf-lib'
import { hasXfa } from './compose/form'
import { arrayAt, at, dictAt, dictsIn, entriesOf, itemsAt, name, textAt } from './compose/objects'
import { dropWhatNothingRefersTo } from './unreferenced'

const ALWAYS_NEW = ['Creator', 'Producer', 'CreationDate', 'ModDate', 'Trapped']
const GIVEN_BY_READ = ['Title', 'Author', 'Subject', 'Keywords']

const isScript = (action: PDFDict | undefined) => at(action, 'S') === name('JavaScript')
function textOf(script: PDFDict): string {
  const written = at(script, 'JS')
  return written instanceof PDFStream ? written.getContentsString() : (textAt(script, 'JS') ?? '')
}
const DEFAULTS = ['UseNone', 'SinglePage'].map(name)
function holds(dict: PDFDict | undefined, key: string): boolean {
  const value = at(dict, key)
  if (value instanceof PDFDict) return value.keys().length > 0
  return value !== undefined && value !== PDFNull && !DEFAULTS.some((each) => each === value)
}
const hasNames = ({ catalog }: PDFDocument, kind: string): boolean =>
  entriesOf(dictAt(dictAt(catalog, 'Names'), kind), 'Names').length > 0
/** The bytes of a name are UTF-8 (ISO 32000-2, 7.3.5). */
const nameOf = (key: PDFName) => new TextDecoder().decode(key.asBytes())
const inFile = (isThere: boolean) => (isThere ? ['file'] : [])
const inPages = (document: PDFDocument, ...keys: string[]) =>
  document.getPages().some(({ node }) => keys.some((key) => holds(node, key))) ? ['pages'] : []

const FINDERS = {
  tags({ catalog }) {
    const tree = dictAt(catalog, 'StructTreeRoot')
    return inFile(itemsAt(tree, 'K').length > 0 || dictAt(tree, 'K') !== undefined)
  },
  /** pdf-lib copies the scripts of a page along with it, and not those of the file. */
  scripts: (document) => [
    ...inFile(
      holds(document.catalog, 'AA') ||
        isScript(dictAt(document.catalog, 'OpenAction')) ||
        hasNames(document, 'JavaScript'),
    ),
    ...Array.from(dictsIn(document)).filter(isScript).map(textOf),
  ],
  xfa: (document) => inFile(hasXfa(document)),
  layers: ({ catalog }) =>
    inFile(Boolean(arrayAt(dictAt(catalog, 'OCProperties'), 'OCGs')?.size())),
  viewerSettings: (document) => [
    ...inFile(
      ['Collection', 'PageLayout', 'PageMode', 'ViewerPreferences'].some((key) =>
        holds(document.catalog, key),
      ) ||
        (holds(document.catalog, 'OpenAction') &&
          !isScript(dictAt(document.catalog, 'OpenAction'))),
    ),
    ...inPages(document, 'Trans', 'Dur'),
  ],
  language: ({ catalog }) => inFile(Boolean(textAt(catalog, 'Lang'))),
  articles: ({ catalog }) => inFile(Boolean(arrayAt(catalog, 'Threads')?.size())),
  templates: (document) => inFile(hasNames(document, 'Templates')),
  colorProfile: ({ catalog }) => inFile(Boolean(arrayAt(catalog, 'OutputIntents')?.size())),
  applicationData: (document) => [
    ...inFile(['PieceInfo', 'DPartRoot', 'SpiderInfo'].some((key) => holds(document.catalog, key))),
    ...inPages(document, 'PieceInfo', 'DPart'),
  ],
} satisfies Record<string, (document: PDFDocument) => string[]>

export type PartBesidePages = keyof typeof FINDERS
type BesidePages = { parts: Record<PartBesidePages, string[]>; properties: string[] }

async function readBesidePages(file: Uint8Array): Promise<BesidePages> {
  const document = await PDFDocument.load(file, { updateMetadata: false })
  dropWhatNothingRefersTo(document)
  const info = document.context.lookup(document.context.trailerInfo.Info)
  const properties = info instanceof PDFDict ? info.keys().map(nameOf) : []
  const parts = Object.entries(FINDERS).map(([part, find]) => [part, find(document)])
  return {
    parts: Object.fromEntries(parts) as BesidePages['parts'],
    properties: properties.filter((key) => ![...ALWAYS_NEW, ...GIVEN_BY_READ].includes(key)),
  }
}

export async function lostBesidePages(
  file: Uint8Array,
  newFile: Uint8Array,
): Promise<{ parts: PartBesidePages[]; properties: string[] }> {
  const [was, is] = [await readBesidePages(file), await readBesidePages(newFile)]
  const gone = (before: string[], after: string[]) => before.filter((one) => !after.includes(one))
  return {
    parts: (Object.keys(was.parts) as PartBesidePages[]).filter(
      (part) => gone(was.parts[part], is.parts[part]).length,
    ),
    properties: gone(was.properties, is.properties),
  }
}
