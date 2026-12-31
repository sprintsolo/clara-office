import type { PdfContent, Place } from '../contract'
import { WrongPlace } from '../editing'
import { bytes, list, number, oneOf, orNull } from '../fields'
import type { Effect } from './effect'
import { LONGEST_SIDE_OF_A_PAGE, page, pageOf, rule, type PdfRule } from './rule'

const pages = list(page, 1)
/** ISO 32000-1, C.2: the least and the most that a side of a page has. */
const side = number(3, LONGEST_SIDE_OF_A_PAGE)

const COMES_ALONG =
  'Bookmarks, links, fields with their values, attached files, layers and page labels come with the pages. A name that both files use gets a number in the second one, and "renamed" of the answer has it. "lost" of the answer has what does not come: scripts, accessibility tags, articles and the older form of the kind XFA. The properties of the second file stay behind. A second file with a password or a signature is "unsupported".'
const LEAVES_NOTHING =
  'What only such a page had is not in the new file. A link to it stays on its page and leads nowhere, and "lost" of the answer has it. The files that are attached to the PDF stay.'

const placesOf = (pages: readonly number[]): Place[] => pages.map((page) => ({ page }))
const afterPlace = (after: number | null): Place[] => (after === null ? [] : [{ page: after }])

function assertPages(file: PdfContent, pages: readonly number[]): void {
  pages.forEach((page) => pageOf(file, page))
  const twice = pages.find((page, index) => pages.indexOf(page) < index)
  if (twice !== undefined) throw new WrongPlace(`Page ${twice} is in the list twice.`)
}

function insertionAfter(after: number | null, file: PdfContent): Effect {
  if (after !== null) pageOf(file, after)
  return { kind: 'insertion', after, replaces: [] }
}

const NO_REQUEST = { requestOf: () => ({}) }

/** GenOffice puts a field in the wrong place on a page that is turned by less than nothing. */
const TURNS = new Map<number, readonly (90 | 180)[]>([
  [90, [90]],
  [180, [180]],
  [-90, [180, 90]],
])

export const PAGE_EDITS: Readonly<Record<string, PdfRule>> = {
  append_document: rule<{ bytes: unknown }>(
    { bytes },
    {},
    {
      usage: '{bytes}',
      limits: `Puts the pages of another PDF after the last one. ${COMES_ALONG}`,
      placesOf: () => [],
      effectOf: () => ({ kind: 'insertion', after: 'last', replaces: [] }),
      brings: ({ bytes }) => ({ file: bytes }),
      ...NO_REQUEST,
    },
  ),
  insert_pages: rule<{ after: number | null; bytes: unknown }>(
    { after: orNull(page), bytes },
    {},
    {
      usage: '{after:pageIndex|null,bytes}',
      limits: `Puts the pages of another PDF after this page, and with null before the first one. ${COMES_ALONG}`,
      placesOf: ({ after }) => afterPlace(after),
      effectOf: ({ after }, file) => insertionAfter(after, file),
      brings: ({ bytes }) => ({ file: bytes }),
      ...NO_REQUEST,
    },
  ),
  replace_pages: rule<{ pages: readonly number[]; bytes: unknown }>(
    { pages, bytes },
    {},
    {
      usage: '{pages:[pageIndex,…],bytes}',
      limits: `Takes these pages out, and puts the pages of another PDF in the place of the first of them. ${COMES_ALONG} ${LEAVES_NOTHING}`,
      placesOf: ({ pages }) => placesOf(pages),
      effectOf({ pages }, file) {
        assertPages(file, pages)
        return { kind: 'insertion', after: Math.min(...pages), replaces: pages }
      },
      brings: ({ bytes }) => ({ file: bytes }),
      ...NO_REQUEST,
    },
  ),
  extract_pages: rule<{ pages: readonly number[] }>(
    { pages },
    {},
    {
      usage: '{pages:[pageIndex,…]}',
      limits: `Leaves only these pages, in this order. To split a file, call \`edit\` once for each part. ${LEAVES_NOTHING}`,
      placesOf: ({ pages }) => placesOf(pages),
      effectOf({ pages }, file) {
        assertPages(file, pages)
        return { kind: 'order', pages, isExtract: true }
      },
      ...NO_REQUEST,
    },
  ),
  deletePage: rule<{ pageIndex: number }>(
    { pageIndex: page },
    {},
    {
      limits: LEAVES_NOTHING,
      placesOf: ({ pageIndex }) => placesOf([pageIndex]),
      effectOf({ pageIndex }, file) {
        pageOf(file, pageIndex)
        return { kind: 'removal', page: pageIndex }
      },
      ...NO_REQUEST,
    },
  ),
  setPageOrder: rule<{ order: readonly number[] }>(
    { order: pages },
    {},
    {
      usage: '{order:[pageIndex,…]}',
      limits: '"order" has every page of the file once, also one that another edit takes out.',
      placesOf: ({ order }) => placesOf(order),
      effectOf({ order }, file) {
        assertPages(file, order)
        if (order.length < file.pages.length)
          throw new WrongPlace(`"order" has ${order.length} of the ${file.pages.length} pages.`)
        return { kind: 'order', pages: order, isExtract: false }
      },
      ...NO_REQUEST,
    },
  ),
  insertBlankPage: rule<{ after: number | null; width: number; height: number }>(
    { after: orNull(page), width: side, height: side },
    {},
    {
      usage: '{after:pageIndex|null,width,height}',
      limits:
        'Adds an empty page after this page, and with null before the first one. "width" and "height" are in points: 595.28 and 841.89 for A4.',
      placesOf: ({ after }) => afterPlace(after),
      effectOf: ({ after }, file) => insertionAfter(after, file),
      brings: ({ width, height }) => ({ emptyPage: [width, height] }),
      ...NO_REQUEST,
    },
  ),
  rotatePages: rule<{ pages: readonly number[]; dir: number }>(
    { pages, dir: oneOf([...TURNS.keys()]) },
    {},
    {
      placesOf: ({ pages }) => placesOf(pages),
      effectOf({ pages, dir }, file) {
        assertPages(file, pages)
        return { kind: 'rotation', pages, degrees: dir }
      },
      requestOf: ({ pages, dir }) => ({
        rotations: pages.flatMap((pageIndex) =>
          TURNS.get(dir)!.map((delta) => ({ pageIndex, delta })),
        ),
      }),
    },
  ),
}
