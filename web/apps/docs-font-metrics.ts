/** What GenOffice's main process reads from the file of an installed font, measured in the page. */
import type { FaceVerticalMetrics } from '@genoffice/font-metrics'
import wordFaces from '@genoffice/font-metrics/word-faces.json'
import wideGlyphs from './east-asian-wide.otf?inline'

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

/** Korean fonts of macOS that GenOffice's table lacks. Their files do not say they are East Asian. */
const KOREAN_OF_MACOS: Record<string, FaceTraits | undefined> = {
  gungseo: { xAvg: null, eastAsian: false },
  headlinea: { xAvg: 0.868, eastAsian: false },
  pcmyungjo: { xAvg: 0.989, eastAsian: false },
  pilgi: { xAvg: 0.979, eastAsian: false },
}

/** Blink rounds ascent and descent to whole pixels. Most fonts have 2048 or 1000 units to the em. */
const EM = 4096
const GENERIC_FAMILIES = ['monospace', 'serif', 'sans-serif']
const HANGUL_KANA_HAN = ['가', 'あ', '一']
const EAST_ASIAN_CODE_PAGE = 1 << 19

/**
 * Blink draws another font for these names when they are not installed, and on a Mac it makes
 * their ascent 15% of the line higher.
 */
const RENAMED_BY_BLINK = ['courier', 'helvetica', 'times']

/** macOS keeps these where GenOffice does not look for fonts. */
const HIDDEN_BY_MACOS = /^pingfang /

const withoutSpaces = (name: string) => name.replaceAll(' ', '')
const knownFamilies = new Set([...Object.keys(system), ...Object.keys(faces)].map(withoutSpaces))

/** Blink also finds a font by a name like `ArialMT` or `Arial-BoldMT`. GenOffice looks for families. */
function isPostScriptName(name: string): boolean {
  const family = name.replace(/(?:ps)?(?:mt|-[a-z]+)$/, '')
  return family !== name && !knownFamilies.has(withoutSpaces(name)) && knownFamilies.has(family)
}

/** A document of its own, where the fonts that the editor and the open file bring do not exist. */
async function openRuler() {
  const frame = document.createElement('iframe')
  frame.style.cssText = 'position:absolute;width:0;height:0;border:0;visibility:hidden'
  frame.ariaHidden = 'true'
  document.body.append(frame)
  const page = frame.contentDocument!
  const wide = new (frame.contentWindow as Window & typeof globalThis).FontFace(
    'Wide',
    `url(${wideGlyphs})`,
  )
  page.fonts.add(await wide.load())
  const line = page.createElement('div')
  line.style.cssText = 'position:absolute;line-height:normal'
  line.append(page.createElement('br'))
  page.body.append(line)
  return { line, canvas: page.createElement('canvas').getContext('2d')! }
}
let ruler: ReturnType<typeof openRuler> | undefined

/** Blink draws no font above 10,000 pixels of the screen, which zoom and a dense screen divide. */
const drawnSize = (element: Element) => parseFloat(getComputedStyle(element).fontSize)

function inUnits(face: Face): FaceVerticalMetrics {
  const units = (ems: number) => Math.round(ems * EM)
  return {
    unitsPerEm: EM,
    hheaAscender: units(face.ascent),
    hheaDescender: -units(face.descent),
    hheaLineGap: units(face.hheaTotal - face.ascent - face.descent),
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

/** The answer to `docs:font-metrics`. It needs no permission; null when the font is not installed. */
export async function measureFont(family: string): Promise<FaceVerticalMetrics | null> {
  const inTable = system[family] ?? faces[family]
  if (RENAMED_BY_BLINK.includes(family))
    return inTable && navigator.platform.startsWith('Mac') ? inUnits(inTable) : null
  if (HIDDEN_BY_MACOS.test(family) || isPostScriptName(family)) return null

  const { line, canvas } = await (ruler ??= openRuler())
  const known = inTable ?? KOREAN_OF_MACOS[family]
  const name = JSON.stringify(family)
  const boxes = GENERIC_FAMILIES.map((fallback) => {
    canvas.font = `${EM}px ${name}, ${fallback}`
    const { fontBoundingBoxAscent, fontBoundingBoxDescent } = canvas.measureText('')
    return { ascent: fontBoundingBoxAscent / EM, descent: fontBoundingBoxDescent / EM }
  })
  const [{ ascent, descent }] = boxes as [(typeof boxes)[number]]
  if (boxes.some((box) => box.ascent !== ascent || box.descent !== descent)) return null

  line.style.fontFamily = name
  line.style.fontSize = `${EM}px`
  canvas.font = `${EM}px ${name}, Wide`
  return inUnits({
    ascent,
    descent,
    hheaTotal: line.getBoundingClientRect().height / drawnSize(line),
    xAvg: known?.xAvg ?? null,
    eastAsian:
      known?.eastAsian ??
      HANGUL_KANA_HAN.some((letter) => canvas.measureText(letter).width < 2 * EM),
  })
}
