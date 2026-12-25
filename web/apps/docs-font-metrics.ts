import type { FaceVerticalMetrics } from '@genoffice/font-metrics'
import wordFaces from '@genoffice/font-metrics/word-faces.json'
import missingMarker from './missing-marker.otf?inline'

interface FaceTraits {
  xAvg: number | null
  eastAsian: boolean
}
interface Face extends FaceTraits {
  hheaTotal: number
  ascent: number
  descent: number
}
const { system, faces } = wordFaces as unknown as Record<
  'system' | 'faces',
  Record<string, Face | undefined>
>

/** What the files of these fonts say, where GenOffice's table has nothing or another version. */
const TRAITS_ON_MACOS: Record<string, FaceTraits | undefined> = {
  'comic sans ms': { xAvg: 0.4683, eastAsian: false },
  gungseo: { xAvg: null, eastAsian: false },
  headlinea: { xAvg: 0.868, eastAsian: false },
  pcmyungjo: { xAvg: 0.989, eastAsian: false },
  pilgi: { xAvg: 0.979, eastAsian: false },
  'trebuchet ms': { xAvg: 0.4536, eastAsian: false },
}
const isMac = navigator.platform.startsWith('Mac')

/** The largest font Blink draws, in pixels of the screen, which zoom and a dense screen divide. */
const LARGEST = 10_000
/** Blink rounds ascent, descent and gap to whole pixels. */
const ROUNDING = 0.55 / LARGEST
const COMMON_UNITS_PER_EM = [1000, 2048, 2000, 1025]
const MARKER = { family: 'Missing Marker', ascent: 10, advance: 3 }
const HANGUL_KANA_HAN = ['가', 'あ', '一']
const EAST_ASIAN_CODE_PAGE = 1 << 19

/**
 * Blink draws another font for these names when they are not installed, and on a Mac it makes
 * their ascent 15% of the line higher.
 */
const RENAMED_BY_BLINK = ['courier', 'helvetica', 'times']

/** macOS 27 keeps the file in a private folder, where GenOffice does not find it. */
const isPingFang = (family: string) => family.startsWith('pingfang ')

const withoutSeparators = (name: string) => name.replace(/[\s\-_]/g, '')
const spellingInTable = new Map(
  [...Object.keys(faces), ...Object.keys(system)].map((name) => [withoutSeparators(name), name]),
)

/** Blink also finds one face by a name like `ArialMT`, `Arial-BoldMT` or `NanumGothicBold`. */
function isPostScriptName(name: string): boolean {
  if (name.includes(' ') || spellingInTable.has(withoutSeparators(name))) return false
  const family = name.replace(/(?:ps)?(?:mt|(?:extra)?bold|light)$/, '')
  const isFamilyAndStyle = /^[!-~]+-[a-z\d]+$/.test(name)
  return isFamilyAndStyle || (family !== name && spellingInTable.has(family))
}

async function openRulerWithoutFontsOfThePage() {
  const frame = document.createElement('iframe')
  frame.style.cssText = 'position:absolute;width:0;height:0;border:0;visibility:hidden'
  frame.ariaHidden = 'true'
  document.body.append(frame)
  const inside = frame.contentDocument!
  const marker = new (frame.contentWindow as Window & typeof globalThis).FontFace(
    MARKER.family,
    `url(${missingMarker})`,
  )
  inside.fonts.add(await marker.load())
  const line = inside.createElement('div')
  line.style.cssText = 'position:absolute;line-height:normal'
  line.append(inside.createElement('br'))
  inside.body.append(line)
  return { line, canvas: inside.createElement('canvas').getContext('2d')! }
}
let openedRuler: Promise<Ruler> | undefined

const computedFontSize = (element: Element) => parseFloat(getComputedStyle(element).fontSize)

function unitsPerEmOf({ ascent, descent, hheaTotal }: Face): number {
  const isWhole = (ems: number, units: number, tolerance: number) =>
    Math.abs(ems * units - Math.round(ems * units)) <= tolerance * units
  return (
    COMMON_UNITS_PER_EM.find(
      (units) =>
        isWhole(ascent, units, ROUNDING) &&
        isWhole(descent, units, ROUNDING) &&
        isWhole(hheaTotal, units, 3 * ROUNDING),
    ) ?? LARGEST
  )
}

function inUnits(face: Face): FaceVerticalMetrics {
  const unitsPerEm = unitsPerEmOf(face)
  const units = (ems: number) => Math.round(ems * unitsPerEm)
  const [ascent, descent] = [units(face.ascent), units(face.descent)]
  return {
    unitsPerEm,
    hheaAscender: ascent,
    hheaDescender: -descent,
    hheaLineGap: units(face.hheaTotal) - ascent - descent,
    typoAscender: null,
    typoDescender: null,
    typoLineGap: null,
    winAscent: null,
    winDescent: null,
    useTypoMetrics: false,
    xAvgCharWidth: face.xAvg === null ? null : units(face.xAvg),
    codePageRange1: face.eastAsian ? EAST_ASIAN_CODE_PAGE : 0,
  }
}

type Ruler = Awaited<ReturnType<typeof openRulerWithoutFontsOfThePage>>

const setFont = (canvas: CanvasRenderingContext2D, family: string) => {
  canvas.font = `${LARGEST}px ${JSON.stringify(family)}, "${MARKER.family}"`
}

function lineBoxOf(family: string, { line, canvas }: Ruler) {
  setFont(canvas, family)
  const { fontBoundingBoxAscent, fontBoundingBoxDescent } = canvas.measureText('')
  const ascent = fontBoundingBoxAscent / LARGEST
  if (ascent === MARKER.ascent) return null

  line.style.fontFamily = JSON.stringify(family)
  line.style.fontSize = `${LARGEST}px`
  const hheaTotal = line.getBoundingClientRect().height / computedFontSize(line)
  return { ascent, descent: fontBoundingBoxDescent / LARGEST, hheaTotal }
}

function hasEastAsianLetter(family: string, { canvas }: Ruler): boolean {
  setFont(canvas, family)
  return HANGUL_KANA_HAN.some(
    (letter) => canvas.measureText(letter).width < MARKER.advance * LARGEST,
  )
}

/** Linux gives Caladea for a missing Cambria. */
const isCaladea = (family: string, { ascent }: { ascent: number }, ruler: Ruler) =>
  family === 'cambria' && lineBoxOf('Caladea', ruler)?.ascent === ascent

export async function measureInstalledFont(family: string): Promise<FaceVerticalMetrics | null> {
  const spelling = spellingInTable.get(withoutSeparators(family)) ?? family
  const inTable = system[spelling] ?? faces[spelling]
  if (RENAMED_BY_BLINK.includes(spelling)) return inTable && isMac ? inUnits(inTable) : null
  if (isPingFang(family) || isPostScriptName(family)) return null

  const ruler = await (openedRuler ??= openRulerWithoutFontsOfThePage())
  const box = lineBoxOf(family, ruler) ?? lineBoxOf(spelling, ruler)
  if (!box || isCaladea(family, box, ruler)) return null
  const { xAvg, eastAsian } = (isMac && TRAITS_ON_MACOS[spelling]) ||
    inTable || { xAvg: null, eastAsian: hasEastAsianLetter(family, ruler) }
  return inUnits({ ...box, xAvg, eastAsian })
}
