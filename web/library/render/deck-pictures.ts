import {
  elementCNvPrId,
  elementDurableId,
  parseDecorations,
  scanSlide,
  type OpenedPptx,
  type Slide,
  type SlideElement,
} from '@genoffice/pptx-engine'
import { buildRenderSlide, type RenderSlide } from '@genoffice/pptx-render'
import {
  attrsOf,
  childrenOf,
  findChild,
  nameOf,
  xmlParser,
  type XNode,
} from '../../../packages/docx-engine/src/xml-utils'
import { resolveTarget } from '../../../packages/pptx-engine/src/zip'
import type { Place } from './contract'
import type {} from './empty-picture'
import { allDifferent } from './printed'

type Archive = OpenedPptx['archive']
type NotLoaded = { background: boolean; nodes: number[] }

/** Runs in the editor, which draws only what the browser could load. */
export function readPicturesNotLoaded(): NotLoaded[] {
  const { slides } = window.claraOpened as { slides: RenderSlide[] }
  const { claraPictures: loaded } = window as unknown as {
    claraPictures: ReadonlyMap<string, HTMLImageElement>
  }
  const isMetafile = (address: string) => /[?&]mime=image%2F(?:x-)?[ew]mf\b/.test(address)
  const isShown = new Map<string, boolean>()
  const canBeSeen = (address: string) => {
    const picture = loaded.get(address)
    if (picture && !isShown.has(address))
      isShown.set(address, !isMetafile(address) || !window.claraIsEmpty(picture))
    return isShown.get(address) ?? false
  }
  const lacksPicture = (value: unknown): boolean =>
    typeof value === 'object' &&
    value !== null &&
    Object.entries(value).some(([key, inside]) =>
      typeof inside === 'string'
        ? (key === 'dataUrl' || key === 'image') && !canBeSeen(inside)
        : lacksPicture(inside),
    )
  return slides.map(({ background, nodes }) => ({
    background: lacksPicture(background),
    nodes: [...nodes.keys()].filter((index) => lacksPicture(nodes[index])),
  }))
}

/** A picture of the XML can name two files, an SVG and a PNG. */
type Picture = { filesInside: string[]; isInFallback: boolean }

const isHidden = (node: XNode) =>
  childrenOf(node)
    .filter((child) => /^p:nv\w+Pr$/.test(nameOf(child) ?? ''))
    .some((child) => /^(?:1|true)$/.test(attrsOf(findChild(child, 'p:cNvPr') ?? {}).hidden ?? ''))

function picturesIn(archive: Archive, part: string, xml: string): Picture[] {
  if (!xml.includes('<a:blip')) return []
  const relationships = archive.readRels(part)
  const all: Picture[] = []
  const idsIn = (node: XNode): (string | undefined)[] => [
    ...(/^(?:a:blip|\w+:svgBlip)$/.test(nameOf(node) ?? '')
      ? [attrsOf(node)['r:embed'], attrsOf(node)['r:link']]
      : []),
    ...childrenOf(node).flatMap(idsIn),
  ]
  const visit = (node: XNode, isInFallback: boolean): void => {
    if (isHidden(node)) return
    if (nameOf(node) !== 'a:blip') {
      for (const child of childrenOf(node))
        visit(child, isInFallback || nameOf(node) === 'mc:Fallback')
      return
    }
    const ids = idsIn(node).filter((id) => id)
    const filesInside = ids
      .map((id) => relationships.get(id!))
      .filter((each) => each !== undefined && each.targetMode !== 'External')
      .map((each) => resolveTarget(part, each!.target))
    if (ids.length) all.push({ filesInside, isInFallback })
  }
  for (const node of xmlParser.parse(xml) as XNode[]) visit(node, false)
  return all
}

const valuesOf = (value: unknown, keys: readonly string[]): string[] =>
  typeof value === 'object' && value !== null
    ? Object.entries(value).flatMap(([key, inside]) =>
        typeof inside === 'string' ? (keys.includes(key) ? [inside] : []) : valuesOf(inside, keys),
      )
    : []

const lacksPart = (archive: Archive, model: unknown) =>
  valuesOf(model, ['mediaRef']).some((part) => part !== '' && !archive.has(part))

type Drawn = { element: SlideElement; part: string; xml: string; place: Place }

const LAYOUT_HIDES_MASTER = /<p:sldLayout\b[^>]*\sshowMasterSp=["'](?:0|false)["']/

const lookOf = ({ type, transform, placeholder }: SlideElement & { placeholder?: string }) =>
  JSON.stringify([type, transform, placeholder])

/** GenOffice puts the shapes of the master before those of the layout, and does not say which is which. */
function inheritedBy({ archive }: OpenedPptx, slide: Slide): Drawn[] {
  const hidesMaster = LAYOUT_HIDES_MASTER.test(archive.readText(slide.layoutPath ?? '') ?? '')
  const sources = [hidesMaster ? undefined : slide.masterPath, slide.layoutPath]
    .filter((part) => part !== undefined)
    .map((part) => {
      const xml = archive.readText(part) ?? ''
      const all = parseDecorations(xml, {}, { hfTypes: new Set(['ftr', 'sldNum', 'dt']) })
      return { part, xml, looks: new Map(all.map((each) => [each.anchor.spIndex, lookOf(each)])) }
    })
  let last = 0
  return (slide.decorations ?? []).flatMap((element) => {
    const { spIndex } = element.anchor
    if (spIndex >= last) sources.shift()
    last = spIndex
    while (sources.length && sources[0]!.looks.get(spIndex) !== lookOf(element)) sources.shift()
    if (!sources.length) return []
    const [{ part, xml }] = sources as [(typeof sources)[number]]
    const { start, end } = scanSlide(xml).elements[-spIndex - 1]!
    return [{ element, part, xml: xml.slice(start, end), place: { part } }]
  })
}

const isDrawnBy = ({ id, ...rest }: SlideElement, wanted: string): boolean =>
  id === wanted ||
  ('userShapes' in rest && !!rest.userShapes?.some((each) => isDrawnBy(each, wanted)))

const chartsOf = (archive: Archive, { part, xml }: Drawn) =>
  [...archive.readRels(part).values()]
    .filter(({ id, type }) => /\/chart(?:Ex)?$/.test(type) && xml.includes(`r:id="${id}"`))
    .map(({ target }) => resolveTarget(part, target))
    .map((chart) => ({ part: chart, xml: archive.readText(chart) ?? '' }))

const BACKGROUND = /<p:bg\b[\s\S]*?<\/p:bg>/

/** GenOffice takes the background of the layout or the master where it does not find the picture of the slide's. */
function backgroundsLeftOut(
  { archive }: OpenedPptx,
  slide: Slide,
  index: number,
  isNotLoaded: boolean,
): Place[] {
  const all: Place[] = []
  for (const part of [slide.path, slide.layoutPath, slide.masterPath]) {
    const [xml] = BACKGROUND.exec((part && archive.readText(part)) ?? '') ?? []
    if (!part || !xml) continue
    const isFound = picturesIn(archive, part, xml).every(({ filesInside }) => filesInside.length)
    if (!isFound || isNotLoaded || lacksPart(archive, slide.background))
      all.push(part === slide.path ? { slide: index } : { part })
    if (isFound) break
  }
  return all
}

export function picturesLeftOut(
  opened: OpenedPptx,
  visible: readonly number[],
  notLoaded: readonly NotLoaded[],
): Place[] {
  const { archive, deck } = opened
  const onSlide = (index: number): Place[] => {
    const slide = deck.slides[index]!
    const { background, nodes: nodesNotLoaded } = notLoaded[index]!
    const { nodes } = buildRenderSlide(slide, deck.size, {
      fitWidthPx: 960,
      media: (part) => (archive.has(part) ? part : undefined),
    })
    const isLeftOut = (drawn: Drawn): boolean => {
      const { element } = drawn
      const own = [...nodes.keys()].filter((node) => isDrawnBy(element, nodes[node]!.sourceId))
      if (!own.length) return false
      if (own.some((node) => nodesNotLoaded.includes(node)) || lacksPart(archive, element))
        return true
      const filesDrawn = new Set(own.flatMap((node) => valuesOf(nodes[node], ['dataUrl', 'image'])))
      return [drawn, ...chartsOf(archive, drawn)]
        .flatMap(({ part, xml }) => picturesIn(archive, part, xml))
        .some((each) =>
          each.isInFallback
            ? !each.filesInside.length
            : !each.filesInside.some((file) => filesDrawn.has(file)),
        )
    }
    const own = slide.elements.map((element) => ({
      element,
      part: slide.path,
      xml: element.anchor.originalXml,
      place: {
        slide: index,
        el: elementDurableId(element) ?? elementCNvPrId(element) ?? element.id,
      },
    }))
    return [
      ...backgroundsLeftOut(opened, slide, index, background),
      ...[...inheritedBy(opened, slide), ...own].filter(isLeftOut).map(({ place }) => place),
    ]
  }
  return allDifferent(visible.flatMap(onSlide))
}
