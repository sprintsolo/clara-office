import {
  createSystemFontMetrics as createMetrics,
  getPrivateFontData as getFontData,
  resetFontRegistry,
} from '../../../apps/slides/src/main/fonts'
import { askPageForOtherName } from '../../apps/slides-font-names'
import { addMissingFiles, isMeasuredFont } from '../../apps/slides-fonts'

export * from '../../../apps/slides/src/main/fonts'

const BUNDLED_FONT_WITH_OUTLINES = 'Carlito'

export function createSystemFontMetrics(): ReturnType<typeof createMetrics> {
  let metrics = createMetrics()
  const seen = new Set<string>()
  const metricsFor = ({ fontFamily }: { fontFamily: string }) => {
    if (seen.has(fontFamily)) return metrics
    seen.add(fontFamily)
    const { added, isInstalled } = addMissingFiles(fontFamily)
    if (!isInstalled) askPageForOtherName(fontFamily)
    if (added) {
      resetFontRegistry()
      metrics = createMetrics()
    }
    return metrics
  }
  return {
    metrics: (style) => metricsFor(style).metrics(style),
    measure: (text, style) => metricsFor(style).measure(text, style),
    displayFamily: (style, text) => metricsFor(style).displayFamily!(style, text),
    substituted: (style) => metricsFor(style).substituted!(style),
    glyphOutline: (character, style) => {
      const outlineIn = (fontFamily: string) =>
        metricsFor(style).glyphOutline!(character, { ...style, fontFamily })
      return outlineIn(style.fontFamily) ?? outlineIn(BUNDLED_FONT_WITH_OUTLINES)
    },
  }
}

export function getPrivateFontData(id: string): ArrayBuffer | null {
  const data = getFontData(id)
  return data && !isMeasuredFont(data) ? data : null
}
