import {
  elementCNvPrId,
  elementDurableId,
  findGroupMember,
  getSlideComments,
  getSlideHidden,
  matchesElementRef,
  openPptx,
  slideDurableId,
  type OpenedPptx,
  type Slide,
} from '@genoffice/pptx-engine'
import { resolveGroupChildId } from '@genoffice/pptx-ops'
import type { Page } from 'playwright-core'
import {
  buildPdfExportHtml,
  exportPageWidthIn,
  PDF_EXPORT_HEIGHT_IN,
  PRINT_READY_SCRIPT,
} from '../../../apps/slides/src/main/pdf-export'
import type { ExportPdfOp } from '../../../apps/slides/src/shared/ipc'
import { resolveTarget } from '../../../packages/pptx-engine/src/zip'
import type { Office } from './browser'
import type { Place } from './contract'
import { exportFrom } from './editor'
import { findSubstitutes, isEastAsian, type Lettering } from './fonts'
import {
  failed,
  LINKED_PICTURE,
  namesSomethingCreated,
  notOpened,
  Refusal,
  type Printed,
} from './printed'

type PlaceInDeck = {
  slide: number | string
  el?: string
  group?: string
  row?: number
  col?: number
}

const isPlaceInDeck = (place: Place): place is PlaceInDeck =>
  'slide' in place && !namesSomethingCreated(place)

// GenOffice does not read this kind, which newer versions of PowerPoint write.
const THREADED_COMMENTS = 'http://schemas.microsoft.com/office/2018/10/relationships/comments'

const NOT_DRAWN_ON_THE_SLIDE = /\/(?:slide|slideLayout|notesSlide|comments|tags|customXml)$/

function partsOf({ archive }: OpenedPptx, { path, layoutPath, masterPath }: Slide): Set<string> {
  const parts = new Set([path, layoutPath, masterPath].filter((part) => part !== undefined))
  for (const part of parts)
    for (const { type, target, targetMode } of archive.readRels(part).values())
      if (targetMode !== 'External' && !NOT_DRAWN_ON_THE_SLIDE.test(type))
        parts.add(resolveTarget(part, target))
  return parts
}

function findSlide({ deck }: OpenedPptx, place: PlaceInDeck): number | undefined {
  const { slide: wanted, el, group, row, col } = place
  if (el === undefined && [group, row, col].some((each) => each !== undefined)) return
  const index = deck.slides.findIndex(
    (slide, index) => index === wanted || slideDurableId(slide) === wanted,
  )
  const slide = deck.slides[index]
  if (!slide) return
  if (el === undefined) return index
  const find = (id: string) => slide.elements.find((each) => matchesElementRef(each, id))
  const isInTable = row !== undefined || col !== undefined
  if (group === undefined) {
    const element = find(el)
    if (!isInTable) return element && index
    if (element?.type !== 'table') return
    const hasCell = element.rows[row ?? 0]?.[col ?? 0] !== undefined
    return hasCell ? index : undefined
  }
  const holder = find(group)
  if (holder?.type !== 'group' || isInTable) return
  const member = resolveGroupChildId(slide, holder.id, el)
  return findGroupMember(slide, holder.id, member) ? index : undefined
}

function slidesOf(
  opened: OpenedPptx,
  partsOfSlides: readonly ReadonlySet<string>[],
  place: Place,
): number[] | undefined {
  const onlySlideOf = (place: PlaceInDeck) => {
    const index = findSlide(opened, place)
    return index === undefined ? undefined : [index]
  }
  if (isPlaceInDeck(place)) return onlySlideOf(place)
  if (!('part' in place) || !opened.archive.has(place.part)) return
  const own = opened.deck.slides.findIndex(({ path }) => path === place.part)
  if ('el' in place && own >= 0) return onlySlideOf({ slide: own, el: place.el })
  return [...partsOfSlides.entries()]
    .filter(([, parts]) => parts.has(place.part))
    .map(([index]) => index)
}

function linkedPictures({ deck, archive }: OpenedPptx, visible: readonly number[]): Place[] {
  const onSlide = (index: number): Place[] => {
    const slide = deck.slides[index]!
    const elements = slide.elements.filter(({ anchor }) =>
      LINKED_PICTURE.test(anchor?.originalXml ?? ''),
    )
    const rest = elements.reduce(
      (xml, { anchor }) => xml.replace(anchor!.originalXml, ''),
      slide.originalXml,
    )
    return [
      ...elements.map((each) => ({
        slide: index,
        el: elementDurableId(each) ?? elementCNvPrId(each) ?? each.id,
      })),
      ...(LINKED_PICTURE.test(rest) ? [{ slide: index }] : []),
    ]
  }
  const inherited = new Set(
    visible.flatMap((index) => [deck.slides[index]!.layoutPath, deck.slides[index]!.masterPath]),
  )
  const parts = [...inherited].filter(
    (part) => part !== undefined && LINKED_PICTURE.test(archive.readText(part) ?? ''),
  )
  return [...visible.flatMap(onSlide), ...parts.map((part) => ({ part: part! }))]
}

const hasComments = ({ archive }: OpenedPptx, { path }: Slide) =>
  getSlideComments(archive, path).length > 0 ||
  [...archive.readRels(path).values()].some(({ type }) => type === THREADED_COMMENTS)

type GlyphRun = {
  text: string
  fontFamily: string
  srcFontFamily?: string
  bold: boolean
  italic: boolean
}

function readLettering(): Lettering[] {
  const { slides } = window.claraOpened as { slides: { hidden?: boolean; nodes: unknown }[] }
  const { __genofficeDisplayFontFamily: displayed } = window as unknown as {
    __genofficeDisplayFontFamily: (name: string) => string
  }
  const all: Lettering[] = []
  const visit = (value: unknown): void => {
    if (typeof value !== 'object' || value === null) return
    const { text, fontFamily, srcFontFamily, bold, italic } = value as GlyphRun
    if (typeof text === 'string' && typeof fontFamily === 'string')
      all.push({
        wanted: srcFontFamily ?? fontFamily,
        family: displayed(fontFamily),
        bold,
        italic,
        text,
      })
    Object.values(value).forEach(visit)
  }
  for (const { hidden, nodes } of slides) if (!hidden) visit(nodes)
  return all
}

type Run = { text: string; fontFamily: string; latinFamily: string }

/** The editor names only the East Asian font of a run that has one for Latin letters too. */
function withLatinFonts(letterings: Lettering[], slides: readonly Slide[]): Lettering[] {
  const runs: Run[] = []
  const visit = (value: unknown): void => {
    if (typeof value !== 'object' || value === null) return
    if ('latinFamily' in value && 'text' in value) runs.push(value as Run)
    Object.values(value).forEach(visit)
  }
  visit(slides)
  return letterings.map((each) => {
    const run =
      !isEastAsian(each.text) &&
      runs.find(({ text, fontFamily }) => fontFamily === each.wanted && text.includes(each.text))
    return run ? { ...each, wanted: run.latinFamily } : each
  })
}

/** Chromium ends when it is given more than 100 MB at once, and pages have many pictures. */
function servePictures(office: Office, html: string): string {
  const served = new Map<string, string>()
  const PICTURE =
    /(<(?:image|img) (?:href|src)=")data:image\/(?:png|jpeg|gif|webp|bmp);base64,([\w+/=]+)/g
  return html.replace(PICTURE, (_, element, base64) => {
    const address =
      served.get(base64) ?? office.serve(`pictures/${served.size}`, Buffer.from(base64, 'base64'))
    served.set(base64, address)
    return element + address
  })
}

async function print(office: Office, page: Page, op: ExportPdfOp): Promise<Buffer> {
  const width = exportPageWidthIn(op.widthPx, op.heightPx)
  const html = buildPdfExportHtml(op.pages, width, PDF_EXPORT_HEIGHT_IN, op.links, op.fontCss)
  await office.showContent(page, servePictures(office, html))
  await page.evaluate(PRINT_READY_SCRIPT)
  return page.pdf({
    width: `${width}in`,
    height: `${PDF_EXPORT_HEIGHT_IN}in`,
    printBackground: true,
  })
}

export async function printDeck(
  source: Uint8Array,
  openOffice: () => Promise<Office>,
): Promise<Printed> {
  const opened = await openPptx(source).catch((error: Error) => {
    throw notOpened(error)
  })
  const { slides } = opened.deck
  const visible = slides.flatMap((slide, index) => (getSlideHidden(slide) ? [] : [index]))
  if (!visible.length)
    throw new Refusal(failed('save', 'The presentation has no slide that is not hidden.'))

  const office = await openOffice()
  const editor = await office.newPage()
  const paper = await office.newPage()
  let pdf: Buffer | undefined
  const report = await exportFrom(
    office,
    {
      page: editor,
      format: 'pptx',
      headlessExport: '/work/presentation.pdf',
      answers: {
        async exportPdf(op: ExportPdfOp) {
          pdf = await print(office, paper, op)
          return { ok: true, path: op.filePath }
        },
      },
    },
    source,
  )
  if (!report.ok || !pdf)
    throw new Refusal(failed(pdf ? 'save' : 'open', report.error ?? 'No PDF came.'))
  const letterings = await editor.evaluate(readLettering)
  const substitutedFonts = await findSubstitutes(paper, withLatinFonts(letterings, slides))
  await office.close()

  const partsOfSlides = slides.map((slide) => partsOf(opened, slide))
  const hidden = [...slides.keys()].filter((index) => !visible.includes(index))
  return {
    pdf,
    shows: visible.map((slide) => [{ slide }]),
    substitutedFonts,
    leftOut: [
      ...hidden.map((slide) => ({ place: { slide }, what: 'hidden slide' })),
      ...visible
        .filter((slide) => hasComments(opened, slides[slide]!))
        .map((slide) => ({ place: { slide }, what: 'comment' })),
      ...linkedPictures(opened, visible).map((place) => ({
        place,
        what: 'picture that is linked from another place',
      })),
    ],
    pagesOf: (place) =>
      slidesOf(opened, partsOfSlides, place)
        ?.map((slide) => visible.indexOf(slide))
        .filter((page) => page >= 0),
  }
}
