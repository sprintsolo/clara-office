import type { ComponentProps } from 'react'
import * as original from '../../../apps/pdf/src/renderer/ribbon/PdfRibbon'

const NOTHING_TO_UNDO = { undoStack: [], redoStack: [], written: { undo: 0, redo: 0 } }

export const PdfRibbon = ({ h }: ComponentProps<typeof original.PdfRibbon>) => (
  <original.PdfRibbon h={h.readOnly ? { ...h, ...NOTHING_TO_UNDO } : h} />
)
