import { parse as parseFile } from 'opentype.js'
import { makeDirs } from '../runtime/fs-tree'
import { placeFile } from '../runtime/node/fs'
import {
  addMarker,
  boxOfInstalled,
  fontOf,
  isMac,
  LARGEST,
  MARKER,
  RENAMED_BY_BLINK,
  unitsPerEmOf,
  type Box,
} from './font-ruler'

const withoutSpaces = (name: string) => name.toLowerCase().replaceAll(' ', '')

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

/** GenOffice cannot find or read the files of these fonts, and draws another font for them. */
const MACOS_FONTS_GENOFFICE_MISSES = new Set(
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

/** With the Korean name before the weight, GenOffice takes Medium for `Apple SD Gothic Neo SemiBold`. */
const namesInFileOf = (family: string) =>
  family === 'Apple SD Gothic Neo' ? [family, 'Apple SD 산돌고딕 Neo'] : [family]

const MONOTYPE_POSTSCRIPT_NAME = /\SMT$/

const WEIGHTS = { Regular: 400, Medium: 500, SemiBold: 600, Bold: 700, ExtraBold: 800 }
const FACES = Object.entries(WEIGHTS).flatMap(([name, weight]) => [
  { name, weight, italic: false },
  { name: `${name} Italic`, weight, italic: true },
])
type Face = (typeof FACES)[number]
type MeasuredFont = ReturnType<typeof measuredFont>

const SIGNATURE_OF_MEASURED_FONT = 0x6d656173
/** Letters set apart are drawn without ligatures. GenOffice measures letter by letter and knows none. */
const APART = 1
/**
 * GenOffice takes a font of another weight for a private one, and hands its file to the page. A page draws
 * the regular and the bold face of a family.
 */
const DRAWN_BOLD = 600

let canvas: OffscreenCanvasRenderingContext2D
const measuredFonts: MeasuredFont[] = []
const files = new Map<string, Uint8Array>()
const isInstalled = new Map<string, boolean>()

export async function prepareFonts(): Promise<void> {
  canvas = new OffscreenCanvas(1, 1).getContext('2d')!
  canvas.fontKerning = 'normal'
  // Blink measures word by word otherwise, without the kerning next to a space.
  canvas.textRendering = 'geometricPrecision'
  canvas.letterSpacing = `${APART}px`
  await addMarker((self as unknown as { fonts: FontFaceSet }).fonts)
  for (const family of STAND_INS) addFiles(family)
}

/** GenOffice also tries a name without its weight, and with the endings of a variable font. */
const namesTriedFor = (family: string) => {
  const words = family.split(' ')
  const shorter = [words.slice(0, -1), words.slice(0, -2)].map((some) => some.join(' '))
  return [family, ...shorter, `${family} Variable`, `${family} VF`].filter(Boolean)
}

export function addMissingFiles(family: string): { added: boolean; isInstalled: boolean } {
  const isAdded = (name: string) => !isInstalled.has(name) && addFiles(name)
  const added = namesTriedFor(family).filter(isAdded).length > 0
  return { added, isInstalled: isInstalled.get(family)! }
}

export function addFiles(name: string, installedAs = name): boolean {
  const box = measureBox(installedAs)
  isInstalled.set(name, box !== null)
  if (!box) return false
  const firstId = measuredFonts.length
  measuredFonts.push(...FACES.map((face) => measuredFont(installedAs, box, face)))
  files.set(
    `${name.replaceAll('/', ' ')}.ttc`,
    collectionOfFaces(namesInFileOf(installedAs), firstId),
  )
  return true
}

export function putFilesInto(folder: string): string[] {
  makeDirs(folder)
  for (const [name, bytes] of files) placeFile(`${folder}/${name}`, bytes)
  return [...files.keys()]
}

const LINUX_FONTCONFIG_ALIASES: Record<string, string> = {
  arial: 'Liberation Sans',
  'times new roman': 'Liberation Serif',
  'courier new': 'Liberation Mono',
  cambria: 'Caladea',
  calibri: 'Carlito',
}

function measureBox(family: string): Box | null {
  const lower = family.toLowerCase()
  const isRenamed = RENAMED_BY_BLINK.includes(lower)
  if (isMac ? MACOS_FONTS_GENOFFICE_MISSES.has(withoutSpaces(family)) : isRenamed) return null
  if (/^pingfang /i.test(family) || MONOTYPE_POSTSCRIPT_NAME.test(family)) return null
  const box = boxOfInstalled(canvas, family)
  if (!box) return null
  if (!isMac && lower in LINUX_FONTCONFIG_ALIASES) {
    const alias = boxOfInstalled(canvas, LINUX_FONTCONFIG_ALIASES[lower]!)
    if (alias && alias.ascent === box.ascent && alias.descent === box.descent) return null
  }
  const { descent } = box
  const ascent = isRenamed ? (box.ascent - 0.15 * descent) / 1.15 : box.ascent
  const unitsPerEm = unitsPerEmOf({ ascent, descent, hheaTotal: ascent + descent })
  const rounded = (ems: number) => Math.round(ems * unitsPerEm) / unitsPerEm
  return { ascent: rounded(ascent), descent: rounded(descent) }
}

function measuredFont(family: string, { ascent, descent }: Box, { weight, italic }: Face) {
  const font = fontOf(family, `${italic ? 'italic' : ''} ${weight}`)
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
    tables: {
      os2: { usWeightClass: weight < DRAWN_BOLD ? 400 : 700 },
      post: { italicAngle: italic ? -12 : 0 },
    },
    charToGlyphIndex: (character: string) => (widthOf(character) < MARKER.advance - 0.1 ? 1 : 0),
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

const [DIRECTORY, NAMES, NAME_RECORDS] = [12, 44, 50]
const WEIGHT_AND_ID = 8
const [FAMILY, SUBFAMILY] = [1, 2]

function collectionOfFaces(families: string[], firstId: number): Uint8Array {
  const recordsOf = (face: Face) => [
    ...families.map((text) => ({ kind: FAMILY, text })),
    { kind: SUBFAMILY, text: face.name },
  ]
  const strings = NAME_RECORDS + 12 * (families.length + 1)
  const sizeOf = (face: Face) =>
    recordsOf(face).reduce((sum, { text }) => sum + 2 * text.length, strings) + WEIGHT_AND_ID
  const header = 12 + 4 * FACES.length
  const file = new DataView(
    new ArrayBuffer(FACES.reduce((sum, face) => sum + sizeOf(face), header)),
  )
  const put = (at: number, ...values: number[]) =>
    values.forEach((value, i) => file.setUint16(at + 2 * i, value))
  const tag = (at: number, text: string) =>
    [...text].forEach((letter, i) => file.setUint8(at + i, letter.charCodeAt(0)))
  tag(0, 'ttcf')
  file.setUint32(8, FACES.length)
  let start = header
  FACES.forEach((face, index) => {
    file.setUint32(12 + 4 * index, start)
    const weight = start + sizeOf(face) - WEIGHT_AND_ID
    file.setUint32(start, SIGNATURE_OF_MEASURED_FONT)
    put(start + 4, 2)
    const tables = [
      ['name', start + NAMES, weight - start - NAMES],
      ['OS/2', weight, WEIGHT_AND_ID],
    ] as const
    tables.forEach(([name, at, length], i) => {
      const entry = start + DIRECTORY + 16 * i
      tag(entry, name)
      file.setUint32(entry + 8, at)
      file.setUint32(entry + 12, length)
    })
    const records = recordsOf(face)
    put(start + NAMES, 0, records.length, strings - NAMES)
    let at = 0
    for (const [i, { kind, text }] of records.entries()) {
      put(start + NAME_RECORDS + 12 * i, 3, 1, 0x409, kind, 2 * text.length, at)
      for (let k = 0; k < text.length; k++) put(start + strings + at + 2 * k, text.charCodeAt(k))
      at += 2 * text.length
    }
    put(weight, 0, 0, face.weight, firstId + index)
    start += sizeOf(face)
  })
  return new Uint8Array(file.buffer)
}

export const isMeasuredFont = (file: ArrayBuffer) =>
  new DataView(file).getUint32(0) === SIGNATURE_OF_MEASURED_FONT

export function parse(...args: Parameters<typeof parseFile>) {
  if (!isMeasuredFont(args[0])) return parseFile(...args)
  const file = new DataView(args[0])
  const weightTable = file.getUint32(DIRECTORY + 16 + 8)
  return measuredFonts[file.getUint16(weightTable + 6)]
}
