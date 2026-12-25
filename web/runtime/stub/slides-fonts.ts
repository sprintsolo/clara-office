import {
  createSystemFontMetrics as createMetrics,
  resetFontRegistry,
} from '../../../apps/slides/src/main/fonts'
import { lookFor } from '../../apps/slides-fonts'
import { askPageFor } from '../../apps/slides-font-names'

export * from '../../../apps/slides/src/main/fonts'

export function createSystemFontMetrics(): ReturnType<typeof createMetrics> {
  let metrics = createMetrics()
  const metricsFor = ({ fontFamily }: { fontFamily: string }) => {
    if (lookFor(fontFamily, askPageFor)) {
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
    glyphOutline: (character, style) => metricsFor(style).glyphOutline!(character, style),
  }
}
