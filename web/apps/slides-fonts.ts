/**
 * GenOffice looks for fonts in the folders of the system and reads the files. A page can do neither, so each
 * installed font that GenOffice looks for has a file here with its name in it, and measures through a canvas.
 */
import { parse as parseFile } from 'opentype.js'
import { makeDirs } from '../runtime/fs-tree'
import { placeFile } from '../runtime/node/fs'
import {
  addMarker,
  boxOf,
  fontOf,
  isMac,
  LARGEST,
  MARKER,
  RENAMED_BY_BLINK,
  unitsPerEmOf,
  type Box,
} from './font-ruler'
import { localFace, withoutWeight } from './local-face'

const withoutSpaces = (name: string) => name.toLowerCase().replaceAll(' ', '')

/** What GenOffice puts in the place of a missing font. */
const STAND_INS = [
  'Apple SD Gothic Neo',
  'AppleGothic',
  'Arial',
  'Batang',
  'Calibri',
  'Courier New',
  'DengXian',
  'DFKai-SB',
  'FangSong',
  'Georgia',
  'Gulim',
  'Hiragino Mincho ProN',
  'Hiragino Sans',
  'KaiTi',
  'Kaiti SC',
  'Malgun Gothic',
  'Meiryo',
  'Microsoft JhengHei',
  'Microsoft YaHei',
  'MingLiU',
  'MS Gothic',
  'MS Mincho',
  'NanumBarunGothic',
  'NanumGothic',
  'NanumMyeongjo',
  'NanumSquare',
  'Nyala',
  'PMingLiU',
  'SimHei',
  'SimSun',
  'Songti SC',
  'Songti TC',
  'STHeiti',
  'STSong',
  'Times New Roman',
  'Verdana',
  'Yu Gothic',
  'Yu Mincho',
  'YuGothic',
  'YuMincho',
  'ヒラギノ明朝 ProN',
  'ヒラギノ角ゴシック',
]

/** Fonts of macOS whose files GenOffice misses or cannot read. It measures and draws another font for them. */
const NOT_FOUND_BY_GENOFFICE = new Set(
  [
    'Academy Engraved LET',
    'Apple Chancery',
    'AppleMyungjo',
    'Arial Hebrew',
    'Arial Hebrew Scholar',
    'Arial Unicode MS',
    'Ayuthaya',
    'Big Caslon',
    'Bodoni 72 Oldstyle',
    'Bodoni 72 Smallcaps',
    'Bradley Hand',
    'Brush Script MT',
    'Chalkboard',
    'Cochin',
    'Corsiva Hebrew',
    'DIN Alternate',
    'DIN Condensed',
    'Euphemia UCAS',
    'GB18030 Bitmap',
    'Grantha Sangam MN',
    'GungSeo',
    'HeadLineA',
    'Heiti SC',
    'Heiti TC',
    'Herculanum',
    'Hiragino Maru Gothic ProN',
    'Hoefler Text',
    'InaiMathi',
    'ITF Devanagari Marathi',
    'Kohinoor Devanagari',
    'Krungthep',
    'Lucida Grande',
    'Marker Felt',
    'Menlo',
    'Monaco',
    'Noteworthy',
    'Noto Nastaliq Urdu',
    'Papyrus',
    'Party LET',
    'PCMyungjo',
    'PilGi',
    'PT Mono',
    'PT Sans',
    'PT Sans Caption',
    'PT Sans Narrow',
    'PT Serif',
    'PT Serif Caption',
    'Sathu',
    'Shree Devanagari 714',
    'SignPainter-HouseScript',
    'Silom',
    'Skia',
    'Symbol',
    'Zapf Dingbats',
    'Zapfino',
  ].map(withoutSpaces),
)

/** GenOffice knows a file by its name, and none is called `ArialMT` or `Arial-BoldMT`. */
const POSTSCRIPT_NAME = /\SMT$/

const STYLES = [
  { name: 'Regular', weight: 400, bold: false, italic: false },
  { name: 'Bold', weight: 700, bold: true, italic: false },
  { name: 'Italic', weight: 400, bold: false, italic: true },
  { name: 'Bold Italic', weight: 700, bold: true, italic: true },
]
type Style = (typeof STYLES)[number]
type MeasuredFont = ReturnType<typeof measuredFont>

/** The first bytes of a file, where a font says its format. */
const MEASURED = 0x6d656173
/** Letters set apart are drawn without ligatures. GenOffice measures letter by letter and knows none. */
const APART = 1

const { fonts } = self as unknown as { fonts: FontFaceSet }
let canvas: OffscreenCanvasRenderingContext2D
const measuredFonts: MeasuredFont[] = []
const files = new Map<string, Uint8Array>()
const isKnown = new Map<string, boolean>()
const lookedFor = new Set<string>()

export async function prepareFonts(): Promise<void> {
  canvas = new OffscreenCanvas(1, 1).getContext('2d')!
  canvas.fontKerning = 'normal'
  // Blink measures word by word otherwise, without the kerning next to a space.
  canvas.textRendering = 'geometricPrecision'
  canvas.letterSpacing = `${APART}px`
  await addMarker(fonts)
  for (const family of STAND_INS) addFilesOf(family)
}

export interface NotFound {
  family: string
  /** `Noto Sans KR Medium` is one face of an installed family. A browser finds it only as a local font. */
  isFaceOfInstalled: boolean
}

/** Looks for a font under every name GenOffice may try for it. Says whether there are new files to read. */
export function lookFor(family: string, whenNotFound: (font: NotFound) => void): boolean {
  if (lookedFor.has(family)) return false
  lookedFor.add(family)
  const base = withoutWeight(family)
  const names = [family, base, `${family} Variable`, `${family} VF`]
  const added = names.filter((name) => !isKnown.has(name) && addFilesOf(name)).length > 0
  if (!isKnown.get(family))
    whenNotFound({ family, isFaceOfInstalled: base !== family && isKnown.get(base)! })
  return added
}

/** Adds the font `family`, or adds it under another of its names. */
export function addFilesOf(name: string, family = name): boolean {
  const box = measureBox(family)
  isKnown.set(name, box !== null)
  if (!box) return false
  for (const style of STYLES) {
    const id = measuredFonts.push(measuredFont(family, box, style)) - 1
    files.set(`${name.replaceAll('/', ' ')} ${style.name}.ttf`, fileWithNames(id, family, style))
  }
  return true
}

export const loadLocalFace = async (name: string): Promise<void> =>
  void fonts.add(await localFace(name).load())

export function putFilesInto(folder: string): string[] {
  makeDirs(folder)
  for (const [name, bytes] of files) placeFile(`${folder}/${name}`, bytes)
  return [...files.keys()]
}

function measureBox(family: string): Box | null {
  const isRenamed = RENAMED_BY_BLINK.includes(family.toLowerCase())
  if (isMac ? NOT_FOUND_BY_GENOFFICE.has(withoutSpaces(family)) : isRenamed) return null
  if (/^pingfang /i.test(family) || POSTSCRIPT_NAME.test(family)) return null
  const box = boxOf(canvas, family)
  if (!box) return null
  const { descent } = box
  const ascent = isRenamed ? (box.ascent - 0.15 * descent) / 1.15 : box.ascent
  const unitsPerEm = unitsPerEmOf({ ascent, descent, hheaTotal: ascent + descent })
  const rounded = (ems: number) => Math.round(ems * unitsPerEm) / unitsPerEm
  return { ascent: rounded(ascent), descent: rounded(descent) }
}

/** The part of an opentype.js font that GenOffice reads. */
function measuredFont(family: string, { ascent, descent }: Box, style: Style) {
  const font = fontOf(family, `${style.italic ? 'italic' : ''} ${style.bold ? 'bold' : ''}`)
  const widths = new Map<string, number>()
  const widthOf = (text: string): number => {
    const known = widths.get(text)
    if (known !== undefined) return known
    canvas.font = font
    const width = (canvas.measureText(text).width - [...text].length * APART) / LARGEST
    widths.set(text, width)
    return width
  }
  return {
    unitsPerEm: 1,
    ascender: ascent,
    descender: -descent,
    tables: { os2: { usWeightClass: style.weight }, post: { italicAngle: style.italic ? -12 : 0 } },
    charToGlyphIndex: (character: string) => (widthOf(character) < MARKER.advance ? 1 : 0),
    getAdvanceWidth(text: string, size: number, { kerning = true } = {}): number {
      let width = 0
      let previous = ''
      for (const character of text) {
        width += widthOf(character)
        if (kerning && previous)
          width += widthOf(previous + character) - widthOf(previous) - widthOf(character)
        previous = character
      }
      return width * size
    },
  }
}

/** What GenOffice reads of a font file before it parses the font: the names and the weight. */
function fileWithNames(id: number, family: string, style: Style): Uint8Array {
  const [NAMES, NAME_RECORDS, STRINGS] = [44, 50, 74]
  const names = [family, style.name]
  const weight = STRINGS + 2 * names.join('').length
  const file = new DataView(new ArrayBuffer(weight + 6))
  const put = (at: number, ...values: number[]) =>
    values.forEach((value, i) => file.setUint16(at + 2 * i, value))
  const tag = (at: number, text: string) =>
    [...text].forEach((letter, i) => file.setUint8(at + i, letter.charCodeAt(0)))
  file.setUint32(0, MEASURED)
  put(4, 2, id)
  tag(12, 'name')
  file.setUint32(20, NAMES)
  tag(28, 'OS/2')
  file.setUint32(36, weight)
  put(NAMES, 0, names.length, STRINGS - NAMES)
  let at = 0
  names.forEach((name, i) => {
    put(NAME_RECORDS + 12 * i, 3, 1, 0x409, i + 1, 2 * name.length, at)
    put(STRINGS + at, ...[...Array(name.length).keys()].map((k) => name.charCodeAt(k)))
    at += 2 * name.length
  })
  put(weight, 0, 0, style.weight)
  return new Uint8Array(file.buffer)
}

/** Stands for opentype.js, which still parses the fonts that come with the editor or a presentation. */
export function parse(...args: Parameters<typeof parseFile>) {
  const file = new DataView(args[0])
  return file.getUint32(0) === MEASURED ? measuredFonts[file.getUint16(6)] : parseFile(...args)
}
