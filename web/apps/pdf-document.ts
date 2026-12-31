import { getUiLang } from '@genoffice/i18n'
import { blankPdfBuffer } from '../../apps/pdf/src/main/blank-pdf'
import {
  createPdfView,
  pdfFileRenamed,
  setPdfRedactionSavedHook,
} from '../../apps/pdf/src/main/pdf-main'
import { wrapHandlers, type WebContents } from '../runtime/electron-main'
import { makeDirs } from '../runtime/fs-tree'
import { moveFileIfThere, WORK } from '../runtime/host'
import { existsSync, placeFile } from '../runtime/node/fs'
import { PDF_MENU_LABELS } from './pdf-menu-labels'

export type PdfView = WebContents & Parameters<typeof pdfFileRenamed>[0]

let shown: { view: PdfView; path: string }
const formerNames = new Set<string>()
export const shownPdf = (): Readonly<typeof shown> => shown

export function showPdf(path: string): PdfView {
  const view = createPdfView(path).webContents as PdfView
  shown = { view, path }
  formerNames.clear()
  return view
}

export function moveShownPdf(to: string): void {
  const { view, path } = shown
  moveFileIfThere(path, to)
  formerNames.add(path)
  pdfFileRenamed(view, path, to)
  shown = { view, path: to }
}

const atPresentName = (path: unknown): unknown =>
  formerNames.has(path as string) && !existsSync(path as string) ? shown.path : path

/**
 * GenOffice reads the file again after a save, by the name that it had when the save began. Without the file it would
 * keep what it just saved as unsaved, and write it a second time.
 */
export function findShownPdfByFormerNames(): void {
  wrapHandlers(
    (channel) => channel.startsWith('pdf:'),
    (_channel, handler) =>
      (event, first, ...rest) =>
        handler(
          event,
          first instanceof Object && 'path' in first
            ? { ...first, path: atPresentName(first.path) }
            : atPresentName(first),
          ...rest,
        ),
  )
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
