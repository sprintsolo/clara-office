import { getUiLang } from '@genoffice/i18n'
import { blankPdfBuffer } from '../../apps/pdf/src/main/blank-pdf'
import {
  createPdfView,
  pdfFileRenamed,
  setPdfRedactionSavedHook,
} from '../../apps/pdf/src/main/pdf-main'
import type { WebContents } from '../runtime/electron-main'
import { makeDirs } from '../runtime/fs-tree'
import { moveFileIfThere, WORK } from '../runtime/host'
import { placeFile } from '../runtime/node/fs'
import { PDF_MENU_LABELS } from './pdf-menu-labels'

export type PdfView = WebContents & Parameters<typeof pdfFileRenamed>[0]

let shown: { view: PdfView; path: string }
export const shownPdf = (): Readonly<typeof shown> => shown

export function showPdf(path: string): PdfView {
  const view = createPdfView(path).webContents as PdfView
  shown = { view, path }
  return view
}

export function moveShownPdf(to: string): void {
  const { view, path } = shown
  moveFileIfThere(path, to)
  pdfFileRenamed(view, path, to)
  shown = { view, path: to }
}

/** A copy without the redacted text, or with a signature, takes the place of the document. */
setPdfRedactionSavedHook((_view, path) => void (shown = { ...shown, path }))

/** Its file is on the in-memory disk from the start, as GenOffice's shell makes one. */
export async function newPdf(): Promise<string> {
  const path = `${WORK}/${PDF_MENU_LABELS[getUiLang()].untitled}.pdf`
  makeDirs(WORK)
  placeFile(path, await blankPdfBuffer())
  return path
}
