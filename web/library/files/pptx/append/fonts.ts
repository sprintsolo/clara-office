import type { OpenedPptx } from '@genoffice/pptx-engine'
import {
  demandKey,
  editedGlyphDemand,
  eotToSfnt,
  sfntCmapLookup,
} from '../../../../../packages/pptx-engine/src/embedded-fonts'
import { appendRelationship } from '../../../../../packages/pptx-engine/src/part-registry'
import {
  decodeNumericCharRefs,
  escapeXmlAttr,
} from '../../../../../packages/pptx-engine/src/xml-utils'
import { relative, setText, type PartsCopy } from '../../append/parts'
import { CannotAppend } from '../../append/refusal'
import { partOf } from '../../links'
import { withList } from './parts'

const PRESENTATION = 'ppt/presentation.xml'
const FONT = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/font'
const STYLES = ['regular', 'bold', 'italic', 'boldItalic'] as const
type Style = (typeof STYLES)[number]
type Font = {
  name: string
  xml: string
  files: Partial<Record<Style, { id: string; part: string }>>
}

function fontsIn({ archive }: OpenedPptx): Font[] {
  const xml = archive.readText(PRESENTATION) ?? ''
  const links = archive.readRels(PRESENTATION)
  return [...xml.matchAll(/<p:embeddedFont>[\s\S]*?<\/p:embeddedFont>/g)].map(([xml]) => {
    const files: Font['files'] = {}
    for (const [, style, id] of xml.matchAll(
      /<p:(regular|bold|italic|boldItalic)\b[^>]*\br:id="([^"]*)"/g,
    )) {
      const link = links.get(id!)
      const part = link && partOf(PRESENTATION, link)
      if (part && archive.has(part)) files[style as Style] = { id: id!, part }
    }
    return { name: /<p:font\b[^>]*\btypeface="([^"]*)"/.exec(xml)?.[1] ?? '', xml, files }
  })
}

const PROMPT = /<p:sp\b[^>]*>(?:(?!<\/p:sp>)[\s\S])*?<p:ph\b[\s\S]*?<\/p:sp>/g
const RUN = /<a:(r|fld)\b[\s\S]*?<\/a:\1>|<(?:c:v|cx:pt)\b[^>]*>[^<]*/g
const BULLET =
  /<a:buFont\b[^>]*\stypeface="([^"]*)"[^>]*>\s*(?:<\/a:buFont>\s*)?<a:buChar\s+char="([^"]*)"/g
const IN_STYLE: Readonly<Record<Style, RegExp>> = {
  regular: /(?:)/,
  bold: /\sb="(?:1|true)"/,
  italic: /\si="(?:1|true)"/,
  boldItalic: /\sb="(?:1|true)"[^>]*\si="(?:1|true)"|\si="(?:1|true)"[^>]*\sb="(?:1|true)"/,
}
const plain = (text: string) =>
  decodeNumericCharRefs(text).replace(
    /&(amp|lt|gt|quot|apos);/g,
    (_, name: string) => ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" })[name]!,
  )
const codesOf = (text: string) =>
  [...plain(text)].map((letter) => letter.codePointAt(0)!).filter((code) => code > 0x20)

/** GenOffice keeps the letters that are in the file, and shows others when a format says capitals. */
function inCapitals<T>(value: T): T {
  if (Array.isArray(value)) return value.map(inCapitals) as T
  if (typeof value !== 'object' || value === null) return value
  const own = Object.fromEntries(
    Object.entries(value).map(([key, inside]) => [key, inCapitals(inside as unknown)]),
  ) as { text?: unknown; cap?: unknown }
  if (typeof own.text === 'string' && /^(?:all|small)$/.test(String(own.cap)))
    own.text += own.text.toUpperCase()
  return own as T
}

type Letters = {
  onSlides: (font: string, style: Style) => number[]
  elsewhere: (font: string, style: Style) => number[]
}
function lettersOf({ deck, archive }: OpenedPptx): Letters {
  const slides = deck.slides.map((slide) => ({
    ...inCapitals(slide),
    structureDirty: true as const,
  }))
  const onSlides = editedGlyphDemand({ slides }) ?? new Map<string, Set<number>>()
  const textsOf = (names: RegExp) =>
    [...archive.entries.keys()]
      .filter((name) => names.test(name))
      .map((name) => archive.readText(name)!)
  const looks = textsOf(/^ppt\/slide(?:s|Layouts|Masters)\/[^/]+\.xml$/)
  const texts = [
    ...textsOf(/^ppt\/slide(?:Layouts|Masters)\/[^/]+\.xml$/).map((xml) => xml.replace(PROMPT, '')),
    ...textsOf(/^ppt\/(?:charts|diagrams|drawings|notesSlides)\/[^/]+\.xml$/),
  ]
  const themes = textsOf(/^ppt\/theme\/[^/]+\.xml$/)
  return {
    onSlides: (font, style) =>
      [font, '*'].flatMap((name) => [...(onSlides.get(demandKey(name, style)) ?? [])]),
    elsewhere: (font, style) => {
      const named = `typeface="${font}"`
      const ofTheme = themes.some((theme) => theme.includes(named))
      const inFont = (run: string) =>
        run.includes(named) || !/<a:latin\b[^>]*\stypeface="[^"+]/.test(run)
      const bullets = looks
        .flatMap((xml) => [...xml.matchAll(BULLET)])
        .filter(([, face]) => face === font)
        .map(([, , bullet]) => bullet!)
      return texts
        .filter((xml) => (ofTheme || xml.includes(named)) && IN_STYLE[style].test(xml))
        .flatMap((xml) => xml.match(RUN) ?? [])
        .filter(inFont)
        .map((run) => /<a:t>([^<]*)/.exec(run)?.[1] ?? />([^<]*)$/.exec(run)?.[1] ?? '')
        .concat(style === 'regular' ? bullets : [])
        .flatMap(codesOf)
    },
  }
}

/** Two files of one font can each lack letters. */
export function joinFonts(opened: OpenedPptx, second: OpenedPptx, copy: PartsCopy): void {
  const theirs = fontsIn(second)
  if (!theirs.length) return
  const here = new Map(fontsIn(opened).map((font) => [font.name.toLowerCase(), font]))
  const { archive } = opened
  const added: string[] = []
  const letters = { ours: lettersOf(opened), theirs: lettersOf(second) }
  const refuse = (font: Font, style: Style): never => {
    throw new CannotAppend(
      `the two files carry the font "${font.name}" (${style}) with other letters, and neither has all that both need, or they cannot be read. Letters would be drawn in another font.`,
    )
  }

  const link = (part: string) => {
    copy.take(part)
    return appendRelationship(
      archive,
      PRESENTATION,
      FONT,
      relative(PRESENTATION, copy.to.get(part)!),
    )
  }
  for (const font of theirs) {
    const own = here.get(font.name.toLowerCase())
    if (!own) {
      const links = new Map(Object.values(font.files).map(({ id, part }) => [id, link(part)]))
      added.push(
        font.xml.replace(/\br:id="([^"]*)"/g, (whole, id: string) =>
          links.has(id) ? `r:id="${links.get(id)}"` : whole,
        ),
      )
      continue
    }
    let { xml } = own
    for (const style of STYLES) {
      const [mine, other] = [own.files[style], font.files[style]]
      if (!mine || !other) {
        if (!mine && !other) continue
        const file = mine ? archive.readBytes(mine.part)! : second.archive.readBytes(other!.part)!
        const { onSlides } = mine ? letters.theirs : letters.ours
        if (!hasAll(file, onSlides(font.name, style))) refuse(font, style)
        if (other) xml = withStyle(xml, style, link(other.part))
        continue
      }
      const files = [archive.readBytes(mine.part)!, second.archive.readBytes(other.part)!] as const
      if (Buffer.compare(...files) === 0) continue
      const drawnBy = STYLES.filter(
        (each) => each === style || (style === 'regular' && !own.files[each] && !font.files[each]),
      )
      const needed = [letters.ours, letters.theirs].flatMap(({ onSlides, elsewhere }, which) =>
        [
          ...drawnBy.flatMap((each) => onSlides(font.name, each)),
          ...elsewhere(font.name, style),
        ].filter(lettersIn(files[which]!) ?? (() => true)),
      )
      const [keeps, has] = files.map((file) => hasAll(file, needed))
      if (keeps) continue
      if (!has) refuse(font, style)
      archive.entries.set(mine.part, files[1])
    }
    if (xml !== own.xml)
      setText(
        archive,
        PRESENTATION,
        archive.readText(PRESENTATION)!.replace(own.xml, () => xml),
      )
  }
  if (added.length) addToList(opened, second, added.join(''))
}

function lettersIn(file: Uint8Array) {
  const font = eotToSfnt(file)
  return font && sfntCmapLookup(font)
}

function hasAll(file: Uint8Array, letters: readonly number[]): boolean {
  if (!letters.length) return true
  const has = lettersIn(file)
  return !!has && letters.every(has)
}

function withStyle(xml: string, style: Style, id: string): string {
  const next = STYLES.slice(STYLES.indexOf(style) + 1).join('|')
  const end = new RegExp(`${next && `<p:(?:${next})\\b|`}</p:embeddedFont>`)
  return xml.replace(end, (found) => `<p:${style} r:id="${id}"/>${found}`)
}

function addToList({ archive }: OpenedPptx, second: OpenedPptx, fonts: string): void {
  const xml = archive.readText(PRESENTATION)!
  if (/<\/p:embeddedFontLst>/.test(xml)) {
    setText(
      archive,
      PRESENTATION,
      xml.replace('</p:embeddedFontLst>', (end) => fonts + end),
    )
    return
  }
  const [theirs = ''] = /<p:presentation\b[^>]*>/.exec(second.archive.readText(PRESENTATION)!) ?? []
  const settings = ['embedTrueTypeFonts', 'saveSubsetFonts'].flatMap((name) => {
    const value = new RegExp(`\\s${name}="([^"]*)"`).exec(theirs)?.[1]
    return value === undefined ? [] : [` ${name}="${escapeXmlAttr(value)}"`]
  })
  const list = `<p:embeddedFontLst>${fonts}</p:embeddedFontLst>`
  const [, own = ''] = /<p:presentation\b([^>]*)>/.exec(xml) ?? []
  const attributes = own.replace(/\s(?:embedTrueTypeFonts|saveSubsetFonts)="[^"]*"/g, '')
  const ready = xml
    .replace(/<p:embeddedFontLst\s*\/>/, '')
    .replace(/<p:presentation\b[^>]*>/, () => `<p:presentation${attributes}${settings.join('')}>`)
  setText(archive, PRESENTATION, withList(ready, list))
}
