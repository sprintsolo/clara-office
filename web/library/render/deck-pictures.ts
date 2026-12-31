import {
  elementCNvPrId,
  elementDurableId,
  reparseDeck,
  type OpenedPptx,
  type Slide,
} from '@genoffice/pptx-engine'
import { buildRenderSlide, type RenderSlide } from '@genoffice/pptx-render'
import { relsPathFor, resolveTarget } from '../../../packages/pptx-engine/src/zip'
import type { Place } from './contract'
import type {} from './empty-picture'
import { allDifferent } from './printed'

/**
 * Runs in the editor, and answers for the pictures of each slide in the order of `picturesOf`. The editor also makes
 * a picture of each equation, which is not of the file.
 */
export function readPicturesShown(): boolean[][] {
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
  const visit = (value: unknown): boolean[] =>
    typeof value === 'object' && value !== null
      ? Object.entries(value).flatMap(([key, inside]) => {
          if (typeof inside !== 'string') return visit(inside)
          const isPicture = key === 'dataUrl' || key === 'image'
          return isPicture && inside.startsWith('genoffice-slide-media:') ? [canBeSeen(inside)] : []
        })
      : []
  return slides.map(visit)
}

const valuesOf = (value: unknown, isWanted: (key: string, holder: object) => boolean): string[] =>
  typeof value === 'object' && value !== null
    ? Object.entries(value).flatMap(([key, inside]) => {
        if (typeof inside !== 'string') return valuesOf(inside, isWanted)
        return isWanted(key, value) ? [inside] : []
      })
    : []

const picturesOf = (drawing: unknown) =>
  valuesOf(drawing, (key) => key === 'dataUrl' || key === 'image')

const colorsOf = (drawing: unknown) =>
  valuesOf(
    drawing,
    (key, holder) => key === 'color' && !('text' in holder && !String(holder.text).trim()),
  )

type Picture = { usedBy: string; fileInArchive?: string }

const BLIP = /<a:blip\b[^>]*?(?:\/>|>[\s\S]*?<\/a:blip>)/g
const NAMES_PICTURE = /\sr:(?:embed|link)=["'][^"']/
const PICTURE_FILL = /<a:blipFill\b[\s\S]*?<\/a:blipFill>/g
const LETTERS = /<a:(rPr|defRPr)\b[^>]*(?<!\/)>[\s\S]*?<\/a:\1>/g
const PIE = /<c:(pie|pie3D|ofPie|doughnut)Chart>[\s\S]*?<\/c:\1Chart>/g
const SERIES = /<c:ser>[\s\S]*?<\/c:ser>/g
const POINT_OR_PICTURE_FILL = new RegExp(`<c:dPt>[\\s\\S]*?</c:dPt>|${PICTURE_FILL.source}`, 'g')
const USER_SHAPES = /<c:userShapes\b[\s\S]*<\/c:userShapes>/g
const USER_PICTURE = /<cdr:pic>[\s\S]*?<\/cdr:pic>/g
const TABLE = /<a:tblPr\b[^>]*(?<!\/)>([\s\S]*?)<\/a:tblPr>[\s\S]*?(?=<\/a:tbl>)/g
const VERTICAL_TEXT =
  /<(?:p:txBody>\s*<a:bodyPr|a:tc>(?:(?!<\/a:tc>)[\s\S])*<a:tcPr)\b[^>]*\svert=["'](?:ea|wordArt)Vert["'][\s\S]*?<\/(?:p:txBody|a:tc)>/g
const BULLET_COLOR = /<a:buClr>[\s\S]*?<\/a:buClr>/g
const PICTURE_BULLET = /<a:buBlip>[\s\S]*?<\/a:buBlip>/g

/**
 * The deck as it would be with every picture in the file. Each picture has a name of its own there, and what GenOffice
 * never fills with a picture has a color of its own. So the drawing of a slide holds exactly what should be on it.
 */
function withAllPictures({ archive }: OpenedPptx) {
  const entries = new Map(archive.entries)
  const pictures = new Map<string, Picture>()
  for (const usedBy of archive.entries.keys()) {
    if (!/\.(?:xml|vml)$/i.test(usedBy)) continue
    const relationships = [...archive.readRels(usedBy).values()].filter(({ type }) =>
      type.endsWith('/image'),
    )
    const before = archive.readText(usedBy)!
    if (!relationships.length && !NAMES_PICTURE.test(before)) continue

    const added: string[] = []
    const relate = (id: string, fileInArchive?: string) => {
      const name = `clara/${pictures.size}`
      pictures.set(name, { usedBy, fileInArchive })
      added.push(`<Relationship Id="${id}" Type="/image" Target="/${name}"/>`)
    }
    for (const { id, target } of relationships) {
      const file = resolveTarget(usedBy, target)
      relate(id, archive.has(file) ? file : undefined)
    }
    const color = (fill: string) => {
      if (!NAMES_PICTURE.test(fill)) return fill
      const number = (0x01fe9b + pictures.size * 0x010203) % 0x1000000
      const hex = number.toString(16).padStart(6, '0').toUpperCase()
      pictures.set(`#${hex}`, { usedBy })
      return `<a:solidFill><a:srgbClr val="${hex}"/></a:solidFill>`
    }
    const colorAll = (xml: string) => xml.replace(PICTURE_FILL, color)
    const isKnown = new Set(relationships.map(({ id }) => id))
    const xml = before
      .replace(LETTERS, colorAll)
      .replace(VERTICAL_TEXT, (text) =>
        text
          .replace(BULLET_COLOR, '')
          .replace(
            PICTURE_BULLET,
            (bullet) => `${color(bullet).replaceAll('a:solidFill', 'a:buClr')}<a:buChar char="•"/>`,
          ),
      )
      .replace(TABLE, (table, look: string) => {
        const [behindCells] = look.match(PICTURE_FILL) ?? []
        return behindCells
          ? `${table}<a:tr h="1"><a:tc><a:tcPr>${color(behindCells)}</a:tcPr></a:tc></a:tr>`
          : table
      })
      .replace(PIE, colorAll)
      .replace(SERIES, (series) =>
        series.replace(POINT_OR_PICTURE_FILL, (each) =>
          each.startsWith('<c:dPt') ? each : color(each),
        ),
      )
      .replace(USER_SHAPES, (shapes) =>
        colorAll(shapes).replace(
          USER_PICTURE,
          (picture) =>
            `<cdr:sp><cdr:spPr><a:prstGeom prst="rect"/>${color(picture)}</cdr:spPr></cdr:sp>`,
        ),
      )
      .replace(BLIP, (blip) => {
        const [start] = /^[^>]*>/.exec(blip)!
        const vector = /<\w+:svgBlip\b[^>]*>/.exec(blip)?.[0] ?? ''
        const ids = [start, vector].map((tag) => /\sr:embed=["']([^"']+)/.exec(tag)?.[1])
        if (ids.some((id) => id && isKnown.has(id)) || !NAMES_PICTURE.test(start + vector))
          return blip
        const id = `clara-${pictures.size}`
        relate(id)
        const rest = blip.slice('<a:blip'.length, start.length)
        return `<a:blip r:embed="${id}"${rest.replace(/\sr:(?:embed|link)=(["']).*?\1/g, '')}${blip.slice(start.length)}`
      })
    const written = archive.readText(relsPathFor(usedBy)) ?? ''
    const [, others = ''] = /<Relationships\b[^>]*>([\s\S]*)<\/Relationships>/.exec(written) ?? []
    entries.set(usedBy, Buffer.from(xml))
    entries.set(
      relsPathFor(usedBy),
      Buffer.from(`<Relationships>${others}${added.join('')}</Relationships>`),
    )
  }
  const copy = Object.assign(Object.create(Object.getPrototypeOf(archive)), archive, { entries })
  return { deck: reparseDeck({ archive: copy } as OpenedPptx).deck, pictures }
}

export function picturesLeftOut(
  opened: OpenedPptx,
  visible: readonly number[],
  shown: readonly (readonly boolean[])[],
): Place[] {
  const { archive, deck } = opened
  const draw = (slide: Slide, media: (file: string) => string | undefined) =>
    buildRenderSlide(slide, deck.size, { fitWidthPx: 960, media })
  const notShown = new Set<string>()
  for (const index of visible) {
    const files = picturesOf(
      draw(deck.slides[index]!, (file) => (archive.has(file) ? file : undefined)),
    )
    if (files.length !== shown[index]!.length)
      throw new Error('The editor does not have the same pictures.')
    for (const [at, file] of files.entries()) if (!shown[index]![at]) notShown.add(file)
  }
  const whole = withAllPictures(opened)
  const missingOn = (slide: Slide) => {
    const drawing = draw(slide, (name) => name)
    return [...picturesOf(drawing), ...colorsOf(drawing)]
      .flatMap((name) => whole.pictures.get(name) ?? [])
      .filter(({ fileInArchive: file }) => file === undefined || notShown.has(file))
  }
  return allDifferent(
    visible.flatMap((index) => {
      const slide = whole.deck.slides[index]!
      const bare = { ...slide, background: undefined, decorations: [] }
      return [
        ...missingOn({ ...slide, elements: [] }).map(({ usedBy }) =>
          usedBy === slide.path ? { slide: index } : { part: usedBy },
        ),
        ...slide.elements
          .filter((element) => missingOn({ ...bare, elements: [element] }).length)
          .map((element) => ({
            slide: index,
            el:
              elementDurableId(element) ??
              elementCNvPrId(element) ??
              deck.slides[index]!.elements[slide.elements.indexOf(element)]!.id,
          })),
      ]
    }),
  )
}
