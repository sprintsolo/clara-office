/** Measures fonts through a canvas, in a page or in a worker, without a permission. */
import missingMarker from './missing-marker.otf?inline'

/** The largest font Blink draws, in pixels of the screen, which zoom and a dense screen divide. */
export const LARGEST = 10_000
/** Blink rounds ascent, descent and gap to whole pixels. */
const ROUNDING = 0.55 / LARGEST
/** A font that has every character. Blink draws no letter wider than 32767 pixels. */
export const MARKER = { family: 'Missing Marker', ascent: 10, advance: 3.2 }

/**
 * Blink draws another font for these names when they are not installed, and on a Mac it makes
 * their ascent 15% of the line higher.
 */
export const RENAMED_BY_BLINK = ['courier', 'helvetica', 'times']
export const isMac = navigator.platform.startsWith('Mac')

const COMMON_UNITS_PER_EM = [1000, 2048, 2000, 1025]
export function unitsPerEmOf(line: { ascent: number; descent: number; hheaTotal: number }): number {
  const isWhole = (ems: number, units: number, tolerance: number) =>
    Math.abs(ems * units - Math.round(ems * units)) <= tolerance * units
  return (
    COMMON_UNITS_PER_EM.find(
      (units) =>
        isWhole(line.ascent, units, ROUNDING) &&
        isWhole(line.descent, units, ROUNDING) &&
        isWhole(line.hheaTotal, units, 3 * ROUNDING),
    ) ?? LARGEST
  )
}

export async function addMarker(fonts: FontFaceSet, Font = FontFace): Promise<void> {
  fonts.add(await new Font(MARKER.family, `url(${missingMarker})`).load())
}

export type Canvas = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D
export interface Box {
  ascent: number
  descent: number
}

export const fontOf = (family: string, style = '') =>
  `${style} ${LARGEST}px ${JSON.stringify(family)}, "${MARKER.family}"`

const TIMES = 'Times New Roman'

/** Nothing when the browser does not find the font under this name. */
export function boxOf(canvas: Canvas, family: string): Box | null {
  const measure = (name: string) => {
    canvas.font = fontOf(name)
    return canvas.measureText('Wave')
  }
  const { width, fontBoundingBoxAscent, fontBoundingBoxDescent } = measure(family)
  const ascent = fontBoundingBoxAscent / LARGEST
  if (ascent === MARKER.ascent) return null
  // On a Mac, Blink draws Times New Roman for `Apple SD 산돌고딕 Neo`, the Korean name of a font it has.
  const mayBeTimes = isMac && family.toLowerCase() !== TIMES.toLowerCase()
  if (mayBeTimes && measure(TIMES).width === width) return null
  return { ascent, descent: fontBoundingBoxDescent / LARGEST }
}
