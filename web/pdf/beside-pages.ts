import { PDFDict, PDFDocument, PDFStream } from 'pdf-lib'
import { arrayAt, at, dictAt, dictsIn, name, textAt } from './compose/objects'
import { dropWhatNothingRefersTo } from './unreferenced'

const ALWAYS_NEW = ['Creator', 'Producer', 'CreationDate', 'ModDate', 'Trapped']
const GIVEN_BY_READ = ['Title', 'Author', 'Subject', 'Keywords']

const isScript = (action: PDFDict | undefined) => at(action, 'S') === name('JavaScript')
function textOf(script: PDFDict): string {
  const written = at(script, 'JS')
  return written instanceof PDFStream ? written.getContentsString() : (textAt(script, 'JS') ?? '')
}
const inFile = (isThere: boolean) => (isThere ? ['file'] : [])

/** Each tells what the file has of it. A page that is copied takes its own scripts along, and not those of the file. */
const FINDERS = {
  tags({ catalog }) {
    const tree = dictAt(catalog, 'StructTreeRoot')
    return inFile(arrayAt(tree, 'K') !== undefined || dictAt(tree, 'K') !== undefined)
  },
  scripts: (document) => Array.from(dictsIn(document)).filter(isScript).map(textOf),
  layers: ({ catalog }) =>
    inFile(Boolean(arrayAt(dictAt(catalog, 'OCProperties'), 'OCGs')?.size())),
  viewerSettings: ({ catalog }) =>
    inFile(
      ['PageLayout', 'PageMode', 'ViewerPreferences'].some((key) => catalog.has(name(key))) ||
        (catalog.has(name('OpenAction')) && !isScript(dictAt(catalog, 'OpenAction'))),
    ),
  language: ({ catalog }) => inFile(Boolean(textAt(catalog, 'Lang'))),
  articles: ({ catalog }) => inFile(Boolean(arrayAt(catalog, 'Threads')?.size())),
  templates: ({ catalog }) => inFile(Boolean(dictAt(dictAt(catalog, 'Names'), 'Templates'))),
  colorProfile: ({ catalog }) => inFile(Boolean(arrayAt(catalog, 'OutputIntents')?.size())),
  applicationData: (document) => [
    ...inFile(document.catalog.has(name('PieceInfo'))),
    ...document.getPages().flatMap(({ node }) => (node.has(name('PieceInfo')) ? 'pages' : [])),
  ],
} satisfies Record<string, (document: PDFDocument) => string[]>

export type PartBesidePages = keyof typeof FINDERS
type BesidePages = { parts: Record<PartBesidePages, string[]>; properties: string[] }

async function readBesidePages(file: Uint8Array): Promise<BesidePages> {
  const document = await PDFDocument.load(file, { updateMetadata: false })
  dropWhatNothingRefersTo(document)
  const info = document.context.lookup(document.context.trailerInfo.Info)
  const properties = info instanceof PDFDict ? info.keys().map((key) => key.decodeText()) : []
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
