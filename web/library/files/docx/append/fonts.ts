import { deobfuscateOdttf } from '../../../../../packages/docx-engine/src/font-table'
import { themedRFonts } from '../../../../../packages/docx-engine/src/parse-props'
import { sfntCmapLookup } from '../../../../../packages/pptx-engine/src/embedded-fonts'
import { bindUnboundPrefixes } from '../../../../../packages/docx-engine/src/xml-namespaces'
import { decodeXmlText } from '../../../../../packages/docx-engine/src/zotero-doc-props'
import { relative, type PartsCopy } from '../../append/parts'
import { CannotAppend } from '../../append/refusal'
import { partOf } from '../../links'
import { flagOn, OFFICE, withLast, type First, type Second } from './files'
import { slotsOf, type Slots } from './slots'
import { stylesOf } from './styles'
import { themeOf } from './theme'
import {
  attrsOf,
  child,
  childrenOf,
  nameOf,
  parse,
  putInOrder,
  root,
  setAttribute,
  valueIn,
  visit,
  write,
  type XNode,
} from './xml'

const FACES = ['Regular', 'Bold', 'Italic', 'BoldItalic'] as const
type Face = (typeof FACES)[number]
const FONT = [
  'altName',
  'panose1',
  'charset',
  'family',
  'notTrueType',
  'pitch',
  'sig',
  ...FACES.map((face) => `embed${face}`),
].map((name) => `w:${name}`)

type File = { font: string; face: Face; node: XNode; part: string; bytes: Uint8Array }

const nameIn = (font: XNode) => (attrsOf(font)['w:name'] ?? '').toLowerCase()
const listOf = (file: First | Second) => {
  const xml = file.textOf('fontTable')
  const list = xml ? childrenOf(root(parse(xml))) : []
  return new Map(
    list.filter((node) => nameOf(node) === 'w:font').map((node) => [nameIn(node), node]),
  )
}

function fileOf(file: First | Second, font: XNode, face: Face): File | undefined {
  const node = child(font, `w:embed${face}`)
  const table = file.part('fontTable')!
  const link = node && file.archive.readRels(table).get(attrsOf(node)['r:id'] ?? '')
  const part = link && partOf(table, link)
  const bytes = part && file.archive.readBytes(part)
  if (!node || !bytes) return
  return {
    font: nameIn(font),
    face,
    node,
    part,
    bytes: deobfuscateOdttf(bytes, attrsOf(node)['w:fontKey']),
  }
}

const EAST_ASIAN = 0x2e80
const COMPLEX = /[\u0590-\u08ff\u0900-\u0dff\u0e00-\u0e7f]/
function lettersOf(file: First | Second): (font: string, face: Face) => ReadonlySet<number> {
  const styles = stylesOf(file)
  const { fonts } = themeOf(file)
  const letters = new Map<string, Set<number>>()
  const usual = styles.usual('paragraph')?.id
  const readRun = (run: XNode, paragraph: Slots) => {
    const text = childrenOf(run)
      .filter((node) => nameOf(node) === 'w:t')
      .flatMap((node) => childrenOf(node).map((each) => each['#text'] as string))
      .join('')
    if (!text) return
    const properties = child(run, 'w:rPr')
    const given = new Map([
      ...styles.defaults['w:rPr'],
      ...paragraph,
      ...styles.given(valueIn(properties, 'w:rStyle'), 'w:rPr'),
      ...slotsOf('w:rPr', properties),
    ])
    const isOn = (name: string) => {
      const slot = given.get(`w:rPr/${name}`)
      return !!slot && !/^(?:0|false|off)$/.test(slot.attributes['w:val'] ?? '1')
    }
    const face: Face = isOn('w:b')
      ? isOn('w:i')
        ? 'BoldItalic'
        : 'Bold'
      : isOn('w:i')
        ? 'Italic'
        : 'Regular'
    const named = themedRFonts(
      Object.assign(
        {},
        ...['ascii', 'hAnsi', 'eastAsia', 'cs'].map(
          (slot) => given.get(`w:rPr/w:rFonts/${slot}`)?.attributes,
        ),
      ) as Record<string, string>,
      fonts,
    )
    for (const letter of decodeXmlText(text)) {
      const code = letter.codePointAt(0)!
      if (code <= 0x20) continue
      const drawn = COMPLEX.test(letter)
        ? [named.cs]
        : code >= EAST_ASIAN
          ? [named.eastAsia]
          : [named.ascii, named.hAnsi]
      for (const font of drawn) {
        if (font === undefined) continue
        const key = `${font.toLowerCase()} ${face}`
        letters.set(key, (letters.get(key) ?? new Set()).add(code))
      }
    }
  }
  for (const story of file.stories)
    visit('tree' in file ? file.tree(story) : parse(file.text(story)), (paragraph, name) => {
      if (name !== 'w:p') return
      const style = valueIn(child(paragraph, 'w:pPr'), 'w:pStyle') ?? usual
      const given = styles.given(style, 'w:rPr')
      visit(childrenOf(paragraph), (run, name) => {
        if (name === 'w:p') return false
        if (name === 'w:r') readRun(run, given)
      })
    })
  return (font, face) => letters.get(`${font} ${face}`) ?? new Set()
}

/** Two files of one font can each lack letters, and a document has one file for each face. */
export function joinFonts(first: First, second: Second, copy: PartsCopy): void {
  const theirs = listOf(second)
  const embedded = [...theirs.values()].filter((font) =>
    FACES.some((face) => fileOf(second, font, face)),
  )
  const here = listOf(first)
  const missing = [...theirs].filter(([name]) => !here.has(name)).map(([, font]) => font)
  if (!missing.length && !embedded.length) return
  const table = first.ensure('fontTable', second, 'w:fonts')
  let letters: Record<'ours' | 'theirs', ReturnType<typeof lettersOf>> | undefined
  const lettersIn = (which: 'ours' | 'theirs') =>
    (letters ??= { ours: lettersOf(first), theirs: lettersOf(second) })[which]

  const carried = ({ part, node }: File) => {
    copy.take(part)
    const [id] = first.link(table, [
      { type: `${OFFICE}/font`, target: relative(table, copy.to.get(part)!) },
    ])
    const own = structuredClone(node)
    setAttribute(own, 'r:id', id)
    return own
  }
  for (const font of missing) {
    for (const face of FACES) {
      const file = fileOf(second, font, face)
      const known = child(font, `w:embed${face}`)
      if (file) Object.assign(known!, carried(file))
      else if (known) childrenOf(font).splice(childrenOf(font).indexOf(known), 1)
    }
    first.change(table, (xml) => withLast(xml, 'w:fonts', write([font])))
  }
  for (const font of embedded) {
    const own = here.get(nameIn(font))
    if (!own) continue
    const changed = structuredClone(own)
    /** Word draws a face without a file of its own with that of the regular one. */
    const drawnAsRegular = FACES.filter(
      (face) => face === 'Regular' || !(fileOf(first, own, face) ?? fileOf(second, font, face)),
    )
    const needs = (which: 'ours' | 'theirs', face: Face) =>
      (face === 'Regular' ? drawnAsRegular : [face]).flatMap((each) => [
        ...lettersIn(which)(nameIn(font), each),
      ])
    for (const face of FACES) {
      const [mine, other] = [fileOf(first, own, face), fileOf(second, font, face)]
      if (!mine && !other) continue
      if (mine && other && !Buffer.compare(mine.bytes, other.bytes)) continue
      const drawn = [
        ...needs('ours', face).filter(mine ? lookup(mine) : () => true),
        ...needs('theirs', face).filter(other ? lookup(other) : () => true),
      ]
      if (mine && drawn.every(lookup(mine))) continue
      if (!other || !drawn.every(lookup(other)))
        throw new CannotAppend(
          `the two files carry the font "${attrsOf(font)['w:name']}" (${face.toLowerCase()}) with other letters, and neither has all that both need. Letters would be drawn in another font.`,
        )
      const inside = childrenOf(changed)
      const known = child(changed, `w:embed${face}`)
      if (known) inside[inside.indexOf(known)] = carried(other)
      else putInOrder(changed, carried(other), FONT)
    }
    first.change(table, (xml) =>
      xml.replace(fontElement(attrsOf(own)['w:name']!), (was) => {
        const now = write([changed])
        return now === write([own]) ? was : now
      }),
    )
  }
  if (!embedded.length) return
  first.change(table, (xml) => bindUnboundPrefixes(xml, { r: OFFICE }))
  for (const name of ['w:embedTrueTypeFonts', 'w:saveSubsetFonts']) {
    const isSaid = (file: First | Second) => {
      const settings = file.textOf('settings')
      return !!settings && flagOn(parse(settings), name)
    }
    if (isSaid(second) && !isSaid(first)) first.setting(name, `<${name}/>`, second)
  }
}

const fontElement = (name: string) =>
  new RegExp(
    `<w:font\\s[^>]*w:name="${name.replace(/[$()*+.?[\\\]^{|}]/g, '\\$&')}"[^>]*?(?:/>|>[\\s\\S]*?</w:font>)`,
  )
const lookup = ({ bytes }: File) => sfntCmapLookup(bytes) ?? (() => false)
