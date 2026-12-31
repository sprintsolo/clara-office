import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { pdfOf, stream, text } from '../library/files/tests/pdfs'

const PAGES = ['3 0 R', '5 0 R', '7 0 R']
const FONT = '<< /Type /Font /Subtype /Type1 /BaseFont /Times-Roman >>'

type Given = {
  /** What is written on each page, and in each bookmark. */
  title: string
  value: string
  attached: string
  /** The pages of the named places, which both files can call the same. */
  places: readonly [first: number, last: number]
  isLayerShown?: boolean
  labels?: string
}

/**
 * Three pages with a bookmark each. The first has two links and a field, the second a layer, and the
 * last another place of the field.
 */
export function fileWithParts({
  title,
  value,
  attached,
  places,
  isLayerShown = false,
  labels = '0 << /S /r >> 2 << /S /D >>',
}: Given): Uint8Array {
  const [first, last] = places.map((page) => `[${PAGES[page]} /Fit]`)
  const bookmark = (page: number, more: string) =>
    `<< /Title (${title} ${page + 1}) /Parent 100 0 R /Dest [${PAGES[page]} /Fit] ${more} >>`
  const widget = (page: number) =>
    `<< /Type /Annot /Subtype /Widget /Parent 104 0 R /F 4 /Rect [20 100 200 120] /P ${PAGES[page]} >>`
  const link = (bottom: number, target: string) =>
    `<< /Type /Annot /Subtype /Link /Rect [20 ${bottom} 100 ${bottom + 12}] ${target} >>`
  return pdfOf(
    [
      { drawing: text(`${title} 1`, 20, 200), entries: '/Annots [105 0 R 107 0 R 108 0 R]' },
      {
        drawing: `${text(`${title} 2`, 20, 200)} /OC /Draft BDC ${text(`${title} draft`, 20, 150)} EMC`,
        resources: '/Properties << /Draft 109 0 R >>',
      },
      { drawing: text(`${title} 3`, 20, 200), entries: '/Annots [106 0 R]' },
    ],
    [
      '<< /Type /Outlines /First 101 0 R /Last 103 0 R /Count 3 >>',
      bookmark(0, '/Next 102 0 R'),
      bookmark(1, '/Prev 101 0 R /Next 103 0 R'),
      bookmark(2, '/Prev 102 0 R'),
      `<< /FT /Tx /T (name) /V (${value}) /Kids [105 0 R 106 0 R] >>`,
      widget(0),
      widget(2),
      link(50, '/Dest (last)'),
      link(20, `/A << /S /GoTo /D [${PAGES[1]} /Fit] >>`),
      `<< /Type /OCG /Name (${title} draft) >>`,
      '<< /Type /Filespec /F (prices.csv) /UF (prices.csv) /EF << /F 111 0 R >> >>',
      stream(attached, '/Type /EmbeddedFile'),
    ],
    `/Outlines 100 0 R
     /AcroForm << /Fields [104 0 R] /DA (/Body 12 Tf 0 g) /DR << /Font << /Body ${FONT} >> >> >>
     /Names << /Dests << /Names [(first) ${first} (last) ${last}] >>
               /EmbeddedFiles << /Names [(prices.csv) 110 0 R] >> >>
     /OCProperties << /OCGs [109 0 R] /D << ${isLayerShown ? '' : '/OFF [109 0 R]'} >> >>
     ${labels && `/PageLabels << /Nums [${labels}] >>`}`,
  )
}

type Target = readonly unknown[] | string | null
type Bookmark = { title: string; dest: Target; items: readonly Bookmark[] }
type Annotation = { subtype: string; dest?: Target }
type FieldPlace = { type: string; page: number; value?: string }

/** What PDF.js finds in the file. Pages are counted from 0, and -1 is a page that is not there. */
export async function partsOf(file: Uint8Array) {
  const loading = getDocument({ data: new Uint8Array(file), verbosity: 0 })
  const pdf = await loading.promise
  const pageOf = async (target: Target | undefined): Promise<number> => {
    const found = typeof target === 'string' ? await pdf.getDestination(target) : target
    const page = found?.[0] as Parameters<typeof pdf.getPageIndex>[0] | undefined
    return page ? pdf.getPageIndex(page).catch(() => -1) : -1
  }
  const pages = await Promise.all(
    Array.from({ length: pdf.numPages }, async (_, index) => {
      const page = await pdf.getPage(index + 1)
      const { items } = await page.getTextContent()
      return {
        text: items.flatMap((item) => ('str' in item && item.str ? item.str : [])),
        annotations: (await page.getAnnotations()) as Annotation[],
      }
    }),
  )
  const annotations = pages.flatMap((page, index) =>
    page.annotations.map((annotation) => ({ index, ...annotation })),
  )
  const layers = await pdf.getOptionalContentConfig()
  const fields = Object.entries((await pdf.getFieldObjects()) ?? {}) as [string, FieldPlace[]][]
  const attachments = [...((await pdf.getAttachments()) ?? new Map<string, unknown>()).keys()]
  const outline = ((await pdf.getOutline()) ?? []) as unknown as Bookmark[]
  const parts = {
    texts: pages.map((page) => page.text.join(' | ')),
    bookmarks: await Promise.all(
      outline.map(async ({ title, dest }) => `${title} → ${await pageOf(dest)}`),
    ),
    links: await Promise.all(
      annotations
        .filter(({ subtype }) => subtype === 'Link')
        .map(async ({ index, dest }) => `${index} → ${await pageOf(dest)}`),
    ),
    places: Object.keys(Object.fromEntries(await pdf.getDestinations())).sort(),
    fields: fields.flatMap(([field, places]) =>
      places.flatMap(({ type, page, value }) =>
        type === 'text' ? `${field} = ${value} on ${page}` : [],
      ),
    ),
    attachments: await Promise.all(
      attachments.map(async (file) => {
        const content = await pdf.getAttachmentContent(file)
        return `${file}: ${Buffer.from(content!).toString()}`
      }),
    ),
    labels: await pdf.getPageLabels(),
    layers: [...layers].map(([, { name, visible }]) => `${name}: ${visible ? 'shown' : 'hidden'}`),
  }
  await loading.destroy()
  return parts
}
